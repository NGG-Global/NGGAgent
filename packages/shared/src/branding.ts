import { z } from 'zod';

/**
 * Organisation branding for participants (Phase 10). NGG is the default identity: every field
 * is optional, and an organisation without branding shows NGG's.
 */

export const BRANDING_LIMITS = {
  displayNameMax: 80,
  messageMax: 600,
  logoMaxBytes: 200 * 1024,
  logoTypes: ['image/png', 'image/jpeg', 'image/webp'] as const,
  retentionMinDays: 7,
  retentionMaxDays: 3650,
} as const;

/** NGG's brand magenta, the starting point when an organisation picks its own colour. */
export const NGG_BRAND_COLOR = '#ec008c';

export const HexColorSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/);

const optionalText = (max: number) => z.string().trim().min(1).max(max).nullable();

export const UpdateBrandingRequestSchema = z.strictObject({
  displayName: optionalText(BRANDING_LIMITS.displayNameMax),
  primaryColor: HexColorSchema.nullable(),
  welcomeMessage: optionalText(BRANDING_LIMITS.messageMax),
  completionMessage: optionalText(BRANDING_LIMITS.messageMax),
  /** Shorter than the platform's retention only; null keeps the platform's. */
  transcriptRetentionDays: z
    .number()
    .int()
    .min(BRANDING_LIMITS.retentionMinDays)
    .max(BRANDING_LIMITS.retentionMaxDays)
    .nullable(),
});
export type UpdateBrandingRequest = z.infer<typeof UpdateBrandingRequestSchema>;

export const OrganizationBrandingSchema = z.strictObject({
  organizationId: z.uuid(),
  organizationName: z.string(),
  displayName: z.string().nullable(),
  primaryColor: z.string().nullable(),
  welcomeMessage: z.string().nullable(),
  completionMessage: z.string().nullable(),
  hasLogo: z.boolean(),
  logoUpdatedAt: z.iso.datetime().nullable(),
  transcriptRetentionDays: z.number().int().nullable(),
  /** The platform's transcript retention, the longest an organisation may keep transcripts. */
  platformRetentionDays: z.number().int(),
  /** Organisation administrators edit branding; other members see it. */
  canEdit: z.boolean(),
});
export type OrganizationBranding = z.infer<typeof OrganizationBrandingSchema>;

/** What a participant sees: the organisation's identity, or NGG's (all null). */
export const ParticipantBrandingSchema = z.strictObject({
  displayName: z.string().nullable(),
  primaryColor: z.string().nullable(),
  /** The primary colour darkened, if needed, to 4.5:1 against white for text and buttons. */
  accentColor: z.string().nullable(),
  welcomeMessage: z.string().nullable(),
  completionMessage: z.string().nullable(),
  /** Same-origin address of the logo, or null. */
  logoUrl: z.string().nullable(),
});
export type ParticipantBranding = z.infer<typeof ParticipantBrandingSchema>;

export const DEFAULT_BRANDING: ParticipantBranding = {
  displayName: null,
  primaryColor: null,
  accentColor: null,
  welcomeMessage: null,
  completionMessage: null,
  logoUrl: null,
};

// ---------------------------------------------------------------------------------------------
// Contrast (WCAG 2.x relative luminance)
// ---------------------------------------------------------------------------------------------

function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRatio(a: string, b: string): number {
  const [la, lb] = [luminance(channels(a)), luminance(channels(b))];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const toHex = (rgb: [number, number, number]) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;

/**
 * The colour itself when white text on it reaches 4.5:1 (WCAG AA for normal text), otherwise
 * the same hue darkened step by step until it does.
 */
export function accessibleAccent(hex: string): string {
  const base = channels(hex.toLowerCase());
  for (let step = 0; step <= 20; step += 1) {
    const factor = 1 - step * 0.05;
    const candidate = toHex([base[0] * factor, base[1] * factor, base[2] * factor]);
    if (contrastRatio(candidate, '#ffffff') >= 4.5) return candidate;
  }
  return '#000000';
}
