import { z } from 'zod';
import {
  AiAdminStatusSchema,
  ApiErrorSchema,
  ProviderTestResultSchema,
  RehearsalEvaluationResultSchema,
  EvaluationResponseSchema,
  HealthResponseSchema,
  KnowledgeBaseDetailSchema,
  KnowledgeBaseListResponseSchema,
  KnowledgeBaseListSchema,
  KnowledgeBaseSummarySchema,
  KnowledgeDocumentDetailSchema,
  KnowledgeDocumentSummarySchema,
  KnowledgeSearchResponseSchema,
  KnowledgeUploadTicketSchema,
  KnowledgeVersionTextSchema,
  PublicSimulationSchema,
  SaveDraftResponseSchema,
  SessionResponseSchema,
  SimulationSummarySchema,
  StudioSimulationDetailSchema,
  StudioSimulationListSchema,
  StudioSimulationRowSchema,
  TemplateListSchema,
  TurnResponseSchema,
} from '@ngg/shared';
import type {
  ApiErrorCode,
  CreateSimulationRequest,
  EvaluationRequest,
  KnowledgeBaseCreate,
  KnowledgeExtraction,
  KnowledgeFile,
  KnowledgeMimeType,
  RehearsalEvaluationRequest,
  RehearsalTurnRequest,
  SaveDraftRequest,
  SignInRequest,
  TurnRequest,
} from '@ngg/shared';

export type ClientErrorCode = ApiErrorCode | 'network_error' | 'invalid_response';

export class ApiRequestError extends Error {
  override readonly name = 'ApiRequestError';

  constructor(
    readonly code: ClientErrorCode,
    readonly status: number,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

/** Every response is validated, so contract drift between web and API fails loudly instead of rendering garbage. */
async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...extraHeaders,
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiRequestError('network_error', 0, 'Network request failed');
  }

  const json: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(json);
    if (parsed.success) {
      const { code, message, requestId } = parsed.data.error;
      throw new ApiRequestError(code, response.status, message, requestId);
    }
    // A proxy with no backend (e.g. local dev while the API is stopped) answers 502/504 without our error shape.
    const code =
      response.status === 502 || response.status === 504 ? 'network_error' : 'internal_error';
    throw new ApiRequestError(code, response.status, `HTTP ${response.status}`);
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success)
    throw new ApiRequestError('invalid_response', response.status, 'Unexpected response shape');
  return parsed.data;
}

const SimulationListSchema = z.object({ simulations: z.array(SimulationSummarySchema) });

const post = (body: unknown, signal?: AbortSignal): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
  ...(signal ? { signal } : {}),
});
const put = (body: unknown, signal?: AbortSignal): RequestInit => ({
  method: 'PUT',
  body: JSON.stringify(body),
  ...(signal ? { signal } : {}),
});
const signalOnly = (signal?: AbortSignal): RequestInit => (signal ? { signal } : {});
const sim = (base: string, id: string) => `${base}/simulations/${encodeURIComponent(id)}`;

/**
 * Builder endpoints. `base` is `/api/studio` (database, signed-in creators) or
 * `/api/demo/studio` (demo: examples, templates and rehearsal; drafts stay in the browser).
 */
export function studioApi(base: '/api/studio' | '/api/demo/studio') {
  return {
    list: (signal?: AbortSignal) =>
      request(`${base}/simulations`, StudioSimulationListSchema, signalOnly(signal)).then(
        (r) => r.simulations,
      ),
    get: (id: string, signal?: AbortSignal) =>
      request(sim(base, id), StudioSimulationDetailSchema, signalOnly(signal)),
    create: (body: CreateSimulationRequest) =>
      request(`${base}/simulations`, StudioSimulationDetailSchema, post(body)),
    saveDraft: (id: string, body: SaveDraftRequest, signal?: AbortSignal) =>
      request(`${sim(base, id)}/draft`, SaveDraftResponseSchema, put(body, signal)),
    duplicate: (id: string, name: string) =>
      request(`${sim(base, id)}/duplicate`, StudioSimulationDetailSchema, post({ name })),
    archive: (id: string) =>
      request(`${sim(base, id)}/archive`, StudioSimulationRowSchema, { method: 'POST' }),
    restore: (id: string) =>
      request(`${sim(base, id)}/restore`, StudioSimulationRowSchema, { method: 'POST' }),
    templates: (signal?: AbortSignal) =>
      request(`${base}/templates`, TemplateListSchema, signalOnly(signal)).then((r) => r.templates),
    knowledgeBases: (organizationId: string | null, signal?: AbortSignal) =>
      request(
        `${base}/knowledge-bases${organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : ''}`,
        KnowledgeBaseListSchema,
        signalOnly(signal),
      ).then((r) => r.knowledgeBases),
    /** One rehearsal turn. The conversation id keeps the rehearsal on one model. */
    rehearseTurn: (body: RehearsalTurnRequest, signal?: AbortSignal, keys: RequestKeys = {}) =>
      request(`${base}/rehearsal/turns`, TurnResponseSchema, post(body, signal), keyHeaders(keys)),
    /**
     * Evaluation of a rehearsal. On live models it may be queued as a job: the client resumes it
     * after the server's retry time until it completes (bounded), instead of losing it.
     */
    rehearseEvaluation: async (body: RehearsalEvaluationRequest, signal?: AbortSignal) => {
      const key = newRequestKey();
      let result = await request(
        `${base}/rehearsal/evaluation`,
        RehearsalEvaluationResultSchema,
        post(body, signal),
        keyHeaders({ idempotencyKey: key }),
      );
      const deadline = Date.now() + 3 * 60_000;
      while ('jobId' in result) {
        if (Date.now() > deadline) throw new ApiRequestError('ai_unavailable', 503, 'Timed out');
        await wait(Math.min(15_000, Math.max(2000, result.retryAfterMs)), signal);
        result = await request(
          `${base}/rehearsal/jobs/${encodeURIComponent(result.jobId)}/run`,
          RehearsalEvaluationResultSchema,
          { method: 'POST', ...(signal ? { signal } : {}) },
        );
      }
      return result;
    },
  };
}
export type StudioApi = ReturnType<typeof studioApi>;

export interface RequestKeys {
  idempotencyKey?: string;
  conversationId?: string;
}

function keyHeaders(keys: RequestKeys): Record<string, string> {
  return {
    ...(keys.idempotencyKey ? { 'Idempotency-Key': keys.idempotencyKey } : {}),
    ...(keys.conversationId ? { 'X-NGG-Conversation': keys.conversationId } : {}),
  };
}

/** A random key for idempotent requests (letters, digits and hyphens). */
export function newRequestKey(): string {
  return crypto.randomUUID();
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

const kb = (path: string) => `/api/knowledge${path}`;
const enc = encodeURIComponent;
const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

/**
 * Knowledge bases (signed-in creators). Text is extracted in the browser; the file and the
 * text are sent separately and the API validates both.
 */
export const knowledgeApi = {
  list: (signal?: AbortSignal) =>
    request(kb('/bases'), KnowledgeBaseListResponseSchema, signalOnly(signal)),
  create: (body: KnowledgeBaseCreate) =>
    request(kb('/bases'), KnowledgeBaseSummarySchema, json('POST', body)),
  update: (id: string, body: { name?: string; description?: string }) =>
    request(kb(`/bases/${enc(id)}`), KnowledgeBaseSummarySchema, json('PATCH', body)),
  setArchived: (id: string, archived: boolean) =>
    request(
      kb(`/bases/${enc(id)}/${archived ? 'archive' : 'restore'}`),
      KnowledgeBaseSummarySchema,
      json('POST'),
    ),
  deleteBase: (id: string) => request(kb(`/bases/${enc(id)}`), z.null(), json('DELETE')),
  detail: (id: string, signal?: AbortSignal) =>
    request(kb(`/bases/${enc(id)}`), KnowledgeBaseDetailSchema, signalOnly(signal)),
  addText: (baseId: string, body: { title: string; text: string }) =>
    request(
      kb(`/bases/${enc(baseId)}/documents/text`),
      KnowledgeDocumentSummarySchema,
      json('POST', { ...body, dataClassification: 'fictional' }),
    ),
  registerFile: (baseId: string, title: string, file: KnowledgeFile) =>
    request(
      kb(`/bases/${enc(baseId)}/documents/file`),
      KnowledgeUploadTicketSchema,
      json('POST', { title, file, dataClassification: 'fictional' }),
    ),
  registerFileVersion: (documentId: string, file: KnowledgeFile) =>
    request(
      kb(`/documents/${enc(documentId)}/versions/file`),
      KnowledgeUploadTicketSchema,
      json('POST', file),
    ),
  uploadFile: (versionId: string, file: Blob, mimeType: KnowledgeMimeType) =>
    request(
      kb(`/versions/${enc(versionId)}/file`),
      z.null(),
      { method: 'PUT', body: file },
      { 'Content-Type': mimeType },
    ),
  submitExtraction: (versionId: string, extraction: KnowledgeExtraction) =>
    request(
      kb(`/versions/${enc(versionId)}/extraction`),
      KnowledgeDocumentSummarySchema,
      json('PUT', extraction),
    ),
  document: (id: string, signal?: AbortSignal) =>
    request(kb(`/documents/${enc(id)}`), KnowledgeDocumentDetailSchema, signalOnly(signal)),
  rename: (id: string, title: string) =>
    request(kb(`/documents/${enc(id)}`), KnowledgeDocumentSummarySchema, json('PATCH', { title })),
  setRemoved: (id: string, removed: boolean) =>
    request(
      kb(`/documents/${enc(id)}/${removed ? 'remove' : 'restore'}`),
      KnowledgeDocumentSummarySchema,
      json('POST'),
    ),
  deleteDocument: (id: string) => request(kb(`/documents/${enc(id)}`), z.null(), json('DELETE')),
  correct: (id: string, basedOnVersionId: string, text: string) =>
    request(
      kb(`/documents/${enc(id)}/versions/text`),
      KnowledgeDocumentSummarySchema,
      json('POST', { basedOnVersionId, text }),
    ),
  versionText: (versionId: string, signal?: AbortSignal) =>
    request(kb(`/versions/${enc(versionId)}/text`), KnowledgeVersionTextSchema, signalOnly(signal)),
  /** A plain link: the browser downloads the original file (same origin, cookie session). */
  fileUrl: (versionId: string) => `${API_BASE}${kb(`/versions/${enc(versionId)}/file`)}`,
  search: (baseId: string, query: string) =>
    request(
      kb(`/bases/${enc(baseId)}/search`),
      KnowledgeSearchResponseSchema,
      json('POST', { query }),
    ),
  purgeExpired: (baseId: string) =>
    request(
      kb(`/bases/${enc(baseId)}/purge`),
      z.strictObject({ deleted: z.number().int() }),
      json('POST'),
    ),
};

/** AI gateway administration (platform administrators). */
export const adminAiApi = {
  status: (signal?: AbortSignal) =>
    request('/api/admin/ai/status', AiAdminStatusSchema, signal ? { signal } : {}),
  testProvider: (id: string) =>
    request(`/api/admin/ai/providers/${encodeURIComponent(id)}/test`, ProviderTestResultSchema, {
      method: 'POST',
    }),
  resetProvider: (id: string) =>
    request(`/api/admin/ai/providers/${encodeURIComponent(id)}/reset`, AiAdminStatusSchema, {
      method: 'POST',
    }),
  setKillSwitch: (enabled: boolean) =>
    request('/api/admin/ai/kill-switch', AiAdminStatusSchema, post({ enabled })),
};

export const api = {
  getSession: (signal?: AbortSignal) =>
    request('/api/auth/session', SessionResponseSchema, signal ? { signal } : {}),
  signIn: (body: SignInRequest, signal?: AbortSignal) =>
    request('/api/auth/sign-in', SessionResponseSchema, post(body, signal)),
  /** Ends the session on the server; resolves even if it had already ended. */
  signOut: async () => {
    await request('/api/auth/sign-out', z.null(), { method: 'POST' }).catch((error: unknown) => {
      if (error instanceof ApiRequestError && error.code === 'unauthenticated') return null;
      throw error;
    });
  },
  health: (signal?: AbortSignal) =>
    request('/api/health', HealthResponseSchema, signal ? { signal } : {}),
  listDemoSimulations: (signal?: AbortSignal) =>
    request('/api/demo/simulations', SimulationListSchema, signal ? { signal } : {}).then(
      (r) => r.simulations,
    ),
  getDemoSimulation: (id: string, signal?: AbortSignal) =>
    request(
      `/api/demo/simulations/${encodeURIComponent(id)}`,
      PublicSimulationSchema,
      signal ? { signal } : {},
    ),
  sendDemoTurn: (id: string, body: TurnRequest, signal?: AbortSignal) =>
    request(
      `/api/demo/simulations/${encodeURIComponent(id)}/turns`,
      TurnResponseSchema,
      post(body, signal),
    ),
  evaluateDemo: (id: string, body: EvaluationRequest, signal?: AbortSignal) =>
    request(
      `/api/demo/simulations/${encodeURIComponent(id)}/evaluation`,
      EvaluationResponseSchema,
      post(body, signal),
    ),
};

export function toApiRequestError(error: unknown): ApiRequestError {
  return error instanceof ApiRequestError
    ? error
    : new ApiRequestError('internal_error', 0, 'Unexpected client error');
}
