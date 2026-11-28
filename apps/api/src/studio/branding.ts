import { BRANDING_LIMITS } from '@ngg/shared';
import type { OrganizationBranding, UpdateBrandingRequest } from '@ngg/shared';
import type { Database, SqlClient } from '../db/database';
import { AppError } from '../http/errors';
import { fromBytea } from '../participant/access-code';
import { requireAccess } from './repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type LogoType = (typeof BRANDING_LIMITS.logoTypes)[number];

/** The declared type must match the file's own signature: no SVG, no sniffing. */
export function logoTypeOf(bytes: Uint8Array): LogoType | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  const text = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Organisation branding (Phase 10): read by members, edited by organisation administrators
 * under row level security. The logo is stored in the table (at most 200 KB) so participants
 * can see it without storage access.
 */
export class BrandingRepository {
  constructor(private readonly db: Database) {}

  private as<T>(userId: string, fn: (sql: SqlClient) => Promise<T>): Promise<T> {
    return this.db.asUser(userId, async (sql, request) => {
      requireAccess(request);
      return fn(sql);
    });
  }

  private async roles(sql: SqlClient, organizationId: string) {
    if (!UUID.test(organizationId)) throw new AppError('not_found', 'Organisation not found');
    const [row] = await sql.query<{ member: boolean; admin: boolean; name: string | null }>(
      `select ngg_simulation.has_org_role($1, array['org_admin', 'creator', 'viewer']) as member,
              ngg_simulation.has_org_role($1, array['org_admin']) as admin,
              (select o.name from ngg_simulation.organizations o where o.id = $1) as name`,
      [organizationId],
    );
    if (!row?.member) throw new AppError('not_found', 'Organisation not found');
    return { admin: row.admin, name: row.name ?? '' };
  }

  private async read(sql: SqlClient, organizationId: string): Promise<OrganizationBranding> {
    const { admin, name } = await this.roles(sql, organizationId);
    const [row] = await sql.query<{
      display_name: string | null;
      primary_color: string | null;
      welcome_message: string | null;
      completion_message: string | null;
      has_logo: boolean;
      logo_updated_at: string | Date | null;
      transcript_retention_days: number | null;
    }>(
      `select display_name, primary_color, welcome_message, completion_message,
              logo is not null as has_logo, logo_updated_at, transcript_retention_days
         from ngg_simulation.organization_branding where organization_id = $1`,
      [organizationId],
    );
    const [limits] = await sql.query<{ days: number }>(
      'select transcript_retention_days as days from ngg_simulation.app_limits',
    );
    return {
      organizationId,
      organizationName: name,
      displayName: row?.display_name ?? null,
      primaryColor: row?.primary_color ?? null,
      welcomeMessage: row?.welcome_message ?? null,
      completionMessage: row?.completion_message ?? null,
      hasLogo: row?.has_logo ?? false,
      logoUpdatedAt: row?.logo_updated_at ? new Date(row.logo_updated_at).toISOString() : null,
      transcriptRetentionDays: row?.transcript_retention_days ?? null,
      platformRetentionDays: Number(limits?.days ?? 180),
      canEdit: admin,
    };
  }

  async get(userId: string, organizationId: string): Promise<OrganizationBranding> {
    return this.as(userId, (sql) => this.read(sql, organizationId));
  }

  async update(
    userId: string,
    organizationId: string,
    body: UpdateBrandingRequest,
  ): Promise<OrganizationBranding> {
    return this.as(userId, async (sql) => {
      const current = await this.read(sql, organizationId);
      if (!current.canEdit) throw new AppError('forbidden', 'Only organisation administrators');
      if (
        body.transcriptRetentionDays !== null &&
        body.transcriptRetentionDays > current.platformRetentionDays
      ) {
        throw new AppError('validation_failed', 'Retention longer than the platform allows', [
          { path: 'transcriptRetentionDays', message: 'too_long' },
        ]);
      }
      await sql.query(
        `insert into ngg_simulation.organization_branding
           (organization_id, display_name, primary_color, welcome_message, completion_message,
            transcript_retention_days, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (organization_id) do update
           set display_name = excluded.display_name, primary_color = excluded.primary_color,
               welcome_message = excluded.welcome_message,
               completion_message = excluded.completion_message,
               transcript_retention_days = excluded.transcript_retention_days,
               updated_by = excluded.updated_by`,
        [
          organizationId,
          body.displayName,
          body.primaryColor,
          body.welcomeMessage,
          body.completionMessage,
          body.transcriptRetentionDays,
          userId,
        ],
      );
      return this.read(sql, organizationId);
    });
  }

  async setLogo(
    userId: string,
    organizationId: string,
    bytes: Uint8Array,
    declared: string,
  ): Promise<OrganizationBranding> {
    if (bytes.length === 0 || bytes.length > BRANDING_LIMITS.logoMaxBytes) {
      throw new AppError('payload_too_large', 'The logo is larger than 200 KB');
    }
    const type = logoTypeOf(bytes);
    if (!type || type !== declared) {
      throw new AppError('unsupported_media_type', 'PNG, JPEG or WebP only');
    }
    return this.as(userId, async (sql) => {
      const current = await this.read(sql, organizationId);
      if (!current.canEdit) throw new AppError('forbidden', 'Only organisation administrators');
      await sql.query(
        `insert into ngg_simulation.organization_branding
           (organization_id, logo, logo_mime, logo_updated_at, updated_by)
         values ($1, $2, $3, now(), $4)
         on conflict (organization_id) do update
           set logo = excluded.logo, logo_mime = excluded.logo_mime,
               logo_updated_at = excluded.logo_updated_at, updated_by = excluded.updated_by`,
        [organizationId, bytes, type, userId],
      );
      return this.read(sql, organizationId);
    });
  }

  async deleteLogo(userId: string, organizationId: string): Promise<OrganizationBranding> {
    return this.as(userId, async (sql) => {
      const current = await this.read(sql, organizationId);
      if (!current.canEdit) throw new AppError('forbidden', 'Only organisation administrators');
      await sql.query(
        `update ngg_simulation.organization_branding
            set logo = null, logo_mime = null, logo_updated_at = now(), updated_by = $2
          where organization_id = $1`,
        [organizationId, userId],
      );
      return this.read(sql, organizationId);
    });
  }

  async logo(
    userId: string,
    organizationId: string,
  ): Promise<{ bytes: Uint8Array; mime: string } | null> {
    return this.as(userId, async (sql) => {
      await this.roles(sql, organizationId);
      const [row] = await sql.query<{ logo: unknown; logo_mime: string }>(
        `select logo, logo_mime from ngg_simulation.organization_branding
          where organization_id = $1 and logo is not null`,
        [organizationId],
      );
      const bytes = fromBytea(row?.logo);
      return bytes && row ? { bytes, mime: row.logo_mime } : null;
    });
  }
}
