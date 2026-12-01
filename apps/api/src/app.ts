import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import { KNOWLEDGE_LIMITS, LIMITS } from '@ngg/shared';
import type { ApiError, ApiErrorCode, DatabaseHealth, Simulation } from '@ngg/shared';
import { AIGateway, GatewayUnavailableError } from './ai/gateway';
import type { CoordinatorClient } from './ai/gateway';
import { buildAiBase, coordinatorFromEnv, withCoordinator } from './ai/services';
import type { AiBase, AiServices } from './ai/services';
import { MockProvider } from './ai/providers/mock';
import { CreatorSessions } from './auth/session';
import { SupabaseAuthClient } from './auth/supabase-auth';
import type { FetchLike } from './auth/supabase-auth';
import { AccessTokenVerifier } from './auth/verify-token';
import { parseConfig } from './config';
import type { AppConfig, Bindings } from './config';
import { Database } from './db/database';
import type { Connect } from './db/database';
import { checkDatabase } from './db/health';
import { pgConnector } from './db/pg';
import { createEvaluationResponder, createRoleplayResponder } from './demo/responders';
import { DEMO_SCRIPTS } from './demo/scripts';
import { DEMO_SIMULATIONS, findDemoSimulation } from './demo/simulations';
import { AppError } from './http/errors';
import type { ValidationIssue } from './http/errors';
import type { AppEnv } from './http/types';
import { KnowledgeRepository } from './knowledge/repository';
import { PostgresKnowledgeRetriever } from './knowledge/retrieval';
import { SupabaseKnowledgeStorage } from './knowledge/storage';
import type { KnowledgeStorage } from './knowledge/storage';
import { authRoutes } from './routes/auth';
import { demoRoutes } from './routes/demo';
import { healthRoutes } from './routes/health';
import { knowledgeRoutes } from './routes/knowledge';
import type { KnowledgeServices } from './routes/knowledge';
import { adminAiRoutes } from './routes/admin-ai';
import { studioRoutes } from './routes/studio';
import type { StudioServices } from './routes/studio';
import { ParticipantRepository } from './participant/repository';
import { participantRoutes } from './participant/routes';
import { BrandingRepository } from './studio/branding';
import { WorkshopRepository } from './workshops/repository';
import { workshopRoutes } from './workshops/routes';
import { rehearsalGateway } from './demo/rehearsal';
import { PublishingRepository } from './studio/publishing';
import { ResultsRepository } from './studio/results';
import { StudioRepository } from './studio/repository';

export interface AppDependencies {
  demoGateway: AIGateway;
  demoSimulations: readonly Simulation[];
  /** Outbound fetch for Supabase Auth. Replaced in tests. */
  fetch?: FetchLike;
  /** Database connector for the configured environment. Replaced in tests. */
  connectDatabase?: (env: Bindings) => Connect;
  /** Outbound fetch for AI providers. Replaced in tests. */
  aiFetch?: FetchLike;
  /** Replaces the coordinator Durable Object in tests. */
  aiCoordinator?: CoordinatorClient;
  /** Replaces Supabase Storage for knowledge files in tests. */
  knowledgeStorage?: KnowledgeStorage;
}

/**
 * The connection for the ngg_simulation_api role: Hyperdrive when bound, else the secret.
 * Through Hyperdrive the Worker-to-Hyperdrive leg stays inside Cloudflare and Hyperdrive itself
 * encrypts and verifies the connection to Supabase (with Supabase's CA), so the driver does not
 * negotiate TLS. A direct connection always uses TLS (see pgConnector).
 */
export function databaseConnector(env: Bindings): Connect {
  if (env.HYPERDRIVE?.connectionString) {
    return pgConnector(env.HYPERDRIVE.connectionString, { tls: false });
  }
  if (!env.NGG_DATABASE_URL) {
    return () => Promise.reject(new Error('database not configured'));
  }
  return pgConnector(env.NGG_DATABASE_URL);
}

export function createDefaultDependencies(): AppDependencies {
  const mock = new MockProvider({
    roleplay: createRoleplayResponder(DEMO_SCRIPTS),
    evaluation: createEvaluationResponder(DEMO_SCRIPTS, findDemoSimulation),
  });
  return {
    demoGateway: new AIGateway({
      providers: [mock],
      order: ['mock'],
      timeoutMs: 5000,
    }),
    demoSimulations: DEMO_SIMULATIONS,
  };
}

function errorBody(
  code: ApiErrorCode,
  message: string,
  requestId?: string,
  issues?: readonly ValidationIssue[],
): ApiError {
  return {
    error: {
      code,
      message,
      ...(requestId ? { requestId } : {}),
      ...(issues && issues.length > 0 ? { issues: [...issues] } : {}),
    },
  };
}

/** The first stack frame of an error (a code location only, no data), for operators' logs. */
export function errorLocation(error: Error): string | undefined {
  const frame = error.stack?.split('\n').find((line) => line.trim().startsWith('at '));
  return frame?.trim().slice(3, 200);
}

// Config is parsed once per distinct bindings object rather than on every request.
const configCache = new WeakMap<object, AppConfig>();
function getConfig(env: Bindings | undefined): AppConfig {
  const bindings = env ?? {};
  const cached = configCache.get(bindings);
  if (cached) return cached;
  const config = parseConfig(bindings);
  configCache.set(bindings, config);
  return config;
}

export function createApp(deps: AppDependencies = createDefaultDependencies()) {
  const app = new Hono<AppEnv>();

  // One set of auth and storage services per configuration (the JWKS cache lives here).
  type Services = StudioServices & {
    database: Database;
    knowledge: KnowledgeRepository;
    storage: KnowledgeStorage;
    participants: ParticipantRepository;
    workshops: WorkshopRepository;
  };
  const servicesByConfig = new WeakMap<AppConfig, Services>();
  const resolveServices = (c: Context<AppEnv>): Services | null => {
    const config = c.get('config');
    if (config.auth.mode !== 'supabase') return null;
    let services = servicesByConfig.get(config);
    if (!services) {
      const client = new SupabaseAuthClient(
        config.auth.supabaseUrl,
        config.auth.publishableKey,
        deps.fetch,
      );
      const connect = (deps.connectDatabase ?? databaseConnector)(c.env ?? {});
      const database = new Database(connect);
      services = {
        sessions: new CreatorSessions(
          config.auth,
          client,
          new AccessTokenVerifier(client, config.auth.issuer),
          database,
        ),
        repository: new StudioRepository(database),
        publishing: new PublishingRepository(database),
        results: new ResultsRepository(database),
        branding: new BrandingRepository(database),
        participants: new ParticipantRepository(database),
        workshops: new WorkshopRepository(database),
        database,
        knowledge: new KnowledgeRepository(database),
        storage:
          deps.knowledgeStorage ??
          new SupabaseKnowledgeStorage(
            config.auth.supabaseUrl,
            config.auth.publishableKey,
            deps.fetch,
          ),
      };
      servicesByConfig.set(config, services);
    }
    return services;
  };
  const resolveSessions = (c: Context<AppEnv>): CreatorSessions | null =>
    resolveServices(c)?.sessions ?? null;
  const resolveKnowledge = (c: Context<AppEnv>): KnowledgeServices | null => {
    const services = resolveServices(c);
    if (!services) return null;
    return {
      sessions: services.sessions,
      knowledge: services.knowledge,
      storage: services.storage,
      retrieverFor: (userId) => new PostgresKnowledgeRetriever(services.database, userId),
    };
  };

  // Live AI: settings and adapters are cached per configuration; the coordinator stub and the
  // gateway that uses it are created per request (a Durable Object stub is bound to its request).
  const aiBaseByConfig = new WeakMap<AppConfig, AiBase>();
  const resolveAi = (c: Context<AppEnv>): AiServices => {
    const config = c.get('config');
    let base = aiBaseByConfig.get(config);
    if (!base) {
      base = buildAiBase(c.env ?? {}, config, deps.aiFetch ? { fetch: deps.aiFetch } : {});
      aiBaseByConfig.set(config, base);
    }
    return withCoordinator(base, config, deps.aiCoordinator ?? coordinatorFromEnv(c.env ?? {}));
  };

  app.use('*', requestId());
  app.use('*', async (c, next) => {
    c.set('config', getConfig(c.env));
    await next();
  });
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      xFrameOptions: 'DENY',
      referrerPolicy: 'no-referrer',
    }),
  );
  app.use(
    '/api/*',
    cors({
      origin: (origin, c) => (c.get('config').corsAllowedOrigins.includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-NGG-Conversation'],
      exposeHeaders: ['X-Request-Id'],
      maxAge: 600,
    }),
  );
  const tooLarge = (c: Context<AppEnv>) =>
    c.json(errorBody('payload_too_large', 'Request body is too large', c.get('requestId')), 413);
  const defaultBodyLimit = bodyLimit({ maxSize: LIMITS.requestBodyMaxBytes, onError: tooLarge });
  const studioBodyLimit = bodyLimit({
    maxSize: LIMITS.studioRequestBodyMaxBytes,
    onError: tooLarge,
  });
  const knowledgeBodyLimit = bodyLimit({
    maxSize: LIMITS.knowledgeRequestBodyMaxBytes,
    onError: tooLarge,
  });
  // File uploads: the database's per-file limit is checked against the registered size too.
  const knowledgeUploadLimit = bodyLimit({
    maxSize: KNOWLEDGE_LIMITS.maxFileBytes,
    onError: tooLarge,
  });
  app.use('/api/*', (c, next) => {
    if (/^\/api\/knowledge\/versions\/[^/]+\/file$/.test(c.req.path)) {
      return knowledgeUploadLimit(c, next);
    }
    if (c.req.path.startsWith('/api/knowledge/')) return knowledgeBodyLimit(c, next);
    return /^\/api\/(?:demo\/)?studio\//.test(c.req.path)
      ? studioBodyLimit(c, next)
      : defaultBodyLimit(c, next);
  });
  app.use('/api/*', async (c, next) => {
    await next();
    // API responses are never stored, except where a route sets its own policy (logos).
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  });

  app.route('/api', healthRoutes);

  // Database reachability for operators (e.g. from a tablet). The result is cached per
  // configuration for 30 seconds, so repeated calls cannot open many connections.
  const databaseHealthCache = new WeakMap<AppConfig, { at: number; result: DatabaseHealth }>();
  app.get('/api/health/database', async (c) => {
    const config = c.get('config');
    if (!config.databaseConfigured) {
      return c.json<DatabaseHealth>({
        status: 'not_configured',
        checkedAt: new Date().toISOString(),
      });
    }
    const cached = databaseHealthCache.get(config);
    if (cached && Date.now() - cached.at < 30_000) return c.json(cached.result);
    const result = await checkDatabase((deps.connectDatabase ?? databaseConnector)(c.env ?? {}));
    databaseHealthCache.set(config, { at: Date.now(), result });
    return c.json(result);
  });
  app.route('/api/auth', authRoutes(resolveSessions));
  const resolveLive = async (c: Context<AppEnv>) => {
    const ai = resolveAi(c);
    const userId = c.get('userId');
    if (!ai.gateway || !ai.coordinator || !userId) return null;
    return { gateway: ai.gateway, coordinator: ai.coordinator, userKey: userId };
  };
  const resolveCreatorKnowledge = async (c: Context<AppEnv>) => {
    // Knowledge as the signed-in creator (row level security applies).
    const services = resolveServices(c);
    const userId = c.get('userId');
    return services && userId ? new PostgresKnowledgeRetriever(services.database, userId) : null;
  };
  app.route(
    '/api/studio/workshops',
    workshopRoutes({
      resolve: (c) => {
        const services = resolveServices(c);
        return services?.results
          ? {
              sessions: services.sessions,
              workshops: services.workshops,
              results: services.results,
            }
          : null;
      },
      resolveAi,
      resolveLive,
      resolveKnowledge: resolveCreatorKnowledge,
    }),
  );
  app.route('/api/studio', studioRoutes(resolveServices, resolveLive, resolveCreatorKnowledge));
  app.route(
    '/api',
    participantRoutes(
      (c) => {
        const services = resolveServices(c);
        return services ? { repository: services.participants } : null;
      },
      (c, definition) => {
        const ai = resolveAi(c);
        if (ai.gateway && ai.coordinator) {
          return { gateway: ai.gateway, coordinator: ai.coordinator, mode: 'live' };
        }
        if (c.get('config').mode === 'live') {
          // Live mode never falls back to the mock for participants.
          throw new AppError('ai_unavailable', 'Live AI is not available');
        }
        // Demo mode with a database: the deterministic mock, always labelled simulated.
        return { gateway: rehearsalGateway(definition), coordinator: null, mode: 'demo' };
      },
      // Links that require sign-in: the verified user, if this browser has a creator session.
      async (c) => {
        const user = await resolveSessions(c)?.optionalUser(c);
        return user?.id ?? null;
      },
    ),
  );
  app.route('/api/admin/ai', adminAiRoutes({ resolveAi, resolveSessions }));
  app.route('/api/knowledge', knowledgeRoutes(resolveKnowledge));
  app.route(
    '/api/demo',
    demoRoutes({ gateway: deps.demoGateway, simulations: deps.demoSimulations }),
  );

  app.notFound((c) => c.json(errorBody('not_found', 'Route not found', c.get('requestId')), 404));

  app.onError((error, c) => {
    const id = c.get('requestId');
    if (error instanceof AppError) {
      return c.json(errorBody(error.code, error.message, id, error.issues), error.status);
    }
    if (error instanceof GatewayUnavailableError) {
      console.warn(
        JSON.stringify({
          event: 'ai_unavailable',
          requestId: id,
          reason: error.reason,
          attempts: error.attempts,
        }),
      );
      if (error.retryAfterMs !== undefined) {
        c.header('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))));
      }
      if (error.reason === 'kill_switch') {
        return c.json(
          errorBody('ai_paused', 'The AI service is paused by an administrator.', id),
          503,
        );
      }
      if (error.reason === 'budget_exhausted') {
        return c.json(
          errorBody('capacity_exceeded', 'The daily AI limit has been reached.', id),
          503,
        );
      }
      return c.json(
        errorBody(
          'ai_unavailable',
          'The AI service is temporarily unavailable. Please try again shortly.',
          id,
        ),
        503,
      );
    }
    // Log the error class and where it was thrown, never its message: some messages quote their
    // input (a JSON parse error shows the first characters of the text it could not parse), and
    // that text may be a participant's message or a model's reply.
    console.error(
      JSON.stringify({
        event: 'unhandled_error',
        requestId: id,
        name: error.name,
        at: errorLocation(error),
      }),
    );
    return c.json(errorBody('internal_error', 'An unexpected error occurred', id), 500);
  });

  return app;
}
