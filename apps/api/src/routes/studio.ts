import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import {
  BUILDER_LIMITS,
  CreateLinkRequestSchema,
  CreateSimulationRequestSchema,
  PublishRequestSchema,
  SaveDraftRequestSchema,
  UpdateBrandingRequestSchema,
  createBlankDefinition,
} from '@ngg/shared';
import type { SimulationDefinition, StudioSimulationDetail } from '@ngg/shared';
import type { CreatorSessions } from '../auth/session';
import { AppError } from '../http/errors';
import { requireSameSite } from '../http/same-site';
import type { AppEnv } from '../http/types';
import { readJson } from '../http/validate';
import type { BrandingRepository } from '../studio/branding';
import type { PublishingRepository } from '../studio/publishing';
import type { ResultsRepository } from '../studio/results';
import { resultsRoutes } from '../studio/results-routes';
import type { StudioRepository } from '../studio/repository';
import { rehearsalRoutes } from '../studio/rehearsal-routes';
import type { KnowledgeResolver, LiveResolver } from '../studio/rehearsal-routes';
import { TEMPLATES, findTemplate } from '../templates';

export interface StudioServices {
  sessions: CreatorSessions;
  repository: StudioRepository;
  publishing?: PublishingRepository;
  results?: ResultsRepository;
  branding?: BrandingRepository;
}

/** Resolves the studio services for the current configuration, or null in demo mode. */
export type StudioResolver = (c: Context<AppEnv>) => StudioServices | null;

const DuplicateRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(BUILDER_LIMITS.name),
});
const KnowledgeQuerySchema = z.uuid();

function services(c: Context<AppEnv>, resolve: StudioResolver): StudioServices {
  const found = resolve(c);
  if (!found) {
    throw new AppError('not_implemented', 'Server storage is not enabled in demo mode');
  }
  return found;
}

/** The signed-in user's id; application access is checked by every database request. */
async function userId(c: Context<AppEnv>, resolve: StudioResolver): Promise<string> {
  return (await services(c, resolve).sessions.authenticate(c)).id;
}

const strip = (detail: StudioSimulationDetail & { droppedKnowledge?: unknown }) => ({
  simulation: detail.simulation,
  definition: detail.definition,
});

/**
 * The no-code builder on the database (`/api/studio`), for signed-in creators. Reads and
 * writes go through StudioRepository, which runs as the creator under row level security.
 * Every write must come from this site.
 */
export function studioRoutes(
  resolve: StudioResolver,
  resolveLive?: LiveResolver,
  resolveKnowledge?: KnowledgeResolver,
) {
  const write = async (c: Context<AppEnv>) => {
    requireSameSite(c);
    return userId(c, resolve);
  };
  /**
   * Live AI rehearsals reach the providers without another database request, so a verified
   * Supabase identity is not enough (any account in the shared project has one): the database
   * must confirm an active NGG profile with a creator or administrator role first. This also
   * applies the per-user request limit (begin_user_request).
   */
  const rehearser = async (c: Context<AppEnv>) => {
    requireSameSite(c);
    const session = await services(c, resolve).sessions.current(c);
    const mayRehearse =
      session.user.isPlatformAdmin ||
      session.memberships.some((m) => m.role === 'creator' || m.role === 'org_admin');
    if (!mayRehearse) throw new AppError('forbidden', 'Rehearsals need a creator role');
    return session.user.id;
  };
  const repository = (c: Context<AppEnv>) => services(c, resolve).repository;
  const branding = (c: Context<AppEnv>) => {
    const found = services(c, resolve).branding;
    if (!found) throw new AppError('not_implemented', 'Branding is not available');
    return found;
  };
  const publishing = (c: Context<AppEnv>) => {
    const found = services(c, resolve).publishing;
    if (!found) throw new AppError('not_implemented', 'Publishing is not available');
    return found;
  };
  /** The web app's origin for participant links: this site, or an allowed development origin. */
  const appOrigin = (c: Context<AppEnv>) => {
    const origin = c.req.header('origin');
    const own = new URL(c.req.url).origin;
    return origin && (origin === own || c.get('config').corsAllowedOrigins.includes(origin))
      ? origin
      : own;
  };

  return (
    new Hono<AppEnv>()
      .get('/simulations', async (c) => {
        const user = await userId(c, resolve);
        return c.json({ simulations: await repository(c).list(user) });
      })
      .post('/simulations', async (c) => {
        const user = await write(c);
        const body = await readJson(c, CreateSimulationRequestSchema);
        let definition: SimulationDefinition;
        switch (body.source.kind) {
          case 'blank':
            definition = createBlankDefinition(body.source.locale);
            break;
          case 'template': {
            const template = findTemplate(body.source.templateId);
            if (!template) throw new AppError('not_found', 'Template not found');
            definition = structuredClone(template.definition);
            break;
          }
          case 'import':
            definition = body.source.definition;
            break;
        }
        const created = await repository(c).create(user, {
          organizationId: body.organizationId,
          definition,
        });
        console.warn(
          JSON.stringify({
            event: 'simulation_created',
            requestId: c.get('requestId'),
            source: body.source.kind,
          }),
        );
        return c.json(strip(created), 201);
      })
      .get('/simulations/:id', async (c) => {
        const user = await userId(c, resolve);
        return c.json(strip(await repository(c).get(user, c.req.param('id'))));
      })
      .put('/simulations/:id/draft', async (c) => {
        const user = await write(c);
        const body = await readJson(c, SaveDraftRequestSchema);
        return c.json(
          await repository(c).saveDraft(
            user,
            c.req.param('id'),
            body.definition,
            body.baseRevision,
          ),
        );
      })
      .post('/simulations/:id/duplicate', async (c) => {
        const user = await write(c);
        const body = await readJson(c, DuplicateRequestSchema);
        return c.json(
          strip(await repository(c).duplicate(user, c.req.param('id'), body.name)),
          201,
        );
      })
      .post('/simulations/:id/archive', async (c) => {
        const user = await write(c);
        return c.json(await repository(c).setStatus(user, c.req.param('id'), 'archived'));
      })
      .post('/simulations/:id/restore', async (c) => {
        const user = await write(c);
        return c.json(await repository(c).setStatus(user, c.req.param('id'), 'draft'));
      })
      .get('/simulations/:id/publishing', async (c) => {
        const user = await userId(c, resolve);
        return c.json(await publishing(c).state(user, c.req.param('id')));
      })
      .post('/simulations/:id/publish', async (c) => {
        const user = await write(c);
        const body = await readJson(c, PublishRequestSchema);
        const state = await publishing(c).publish(user, c.req.param('id'), body.revision);
        console.warn(
          JSON.stringify({ event: 'simulation_published', requestId: c.get('requestId') }),
        );
        return c.json(state, 201);
      })
      .post('/simulations/:id/links', async (c) => {
        const user = await write(c);
        const body = await readJson(c, CreateLinkRequestSchema);
        return c.json(
          await publishing(c).createLink(user, c.req.param('id'), body, appOrigin(c)),
          201,
        );
      })
      .post('/simulations/:id/unpublish', async (c) => {
        const user = await write(c);
        const state = await publishing(c).unpublish(user, c.req.param('id'));
        console.warn(
          JSON.stringify({ event: 'simulation_unpublished', requestId: c.get('requestId') }),
        );
        return c.json(state);
      })
      .post('/simulations/:id/links/:linkId/revoke', async (c) => {
        const user = await write(c);
        return c.json(
          await publishing(c).revokeLink(user, c.req.param('id'), c.req.param('linkId')),
        );
      })
      .get('/templates', async (c) => {
        await userId(c, resolve);
        return c.json({ templates: TEMPLATES });
      })
      .get('/knowledge-bases', async (c) => {
        const user = await userId(c, resolve);
        const organizationId = KnowledgeQuerySchema.safeParse(c.req.query('organizationId'));
        if (!organizationId.success) {
          throw new AppError('validation_failed', 'organizationId is required', [
            { path: 'organizationId', message: 'required' },
          ]);
        }
        return c.json({
          knowledgeBases: await repository(c).knowledgeBases(user, organizationId.data),
        });
      })
      // Organisation branding: members read it, organisation administrators edit it.
      .get('/organizations/:orgId/branding', async (c) => {
        const user = await userId(c, resolve);
        return c.json(await branding(c).get(user, c.req.param('orgId')));
      })
      .put('/organizations/:orgId/branding', async (c) => {
        const user = await write(c);
        const body = await readJson(c, UpdateBrandingRequestSchema);
        return c.json(await branding(c).update(user, c.req.param('orgId'), body));
      })
      .get('/organizations/:orgId/branding/logo', async (c) => {
        const user = await userId(c, resolve);
        const logo = await branding(c).logo(user, c.req.param('orgId'));
        if (!logo) throw new AppError('not_found', 'No logo');
        return c.body(new Uint8Array(logo.bytes), 200, {
          'Content-Type': logo.mime,
          'X-Content-Type-Options': 'nosniff',
        });
      })
      .put('/organizations/:orgId/branding/logo', async (c) => {
        const user = await write(c);
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        const declared = (c.req.header('content-type') ?? '').split(';')[0]?.trim() ?? '';
        return c.json(await branding(c).setLogo(user, c.req.param('orgId'), bytes, declared));
      })
      .delete('/organizations/:orgId/branding/logo', async (c) => {
        const user = await write(c);
        return c.json(await branding(c).deleteLogo(user, c.req.param('orgId')));
      })
      .use('/rehearsal/*', async (c, next) => {
        c.set('userId', await rehearser(c));
        await next();
      })
      .route('/rehearsal', rehearsalRoutes(resolveLive, resolveKnowledge))
      .route(
        '/',
        resultsRoutes(
          (c) => {
            const found = services(c, resolve).results;
            if (!found) throw new AppError('not_implemented', 'Results are not available');
            return found;
          },
          (c) => userId(c, resolve),
          write,
          resolveLive,
          resolveKnowledge,
        ),
      )
  );
}
