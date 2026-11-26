import { z } from 'zod';
import {
  ApiErrorSchema,
  EvaluationResponseSchema,
  HealthResponseSchema,
  PublicSimulationSchema,
  SessionResponseSchema,
  SimulationSchema,
  SimulationSummarySchema,
  StudioSimulationSummarySchema,
  TurnResponseSchema,
} from '@ngg/shared';
import type { ApiErrorCode, EvaluationRequest, SignInRequest, TurnRequest } from '@ngg/shared';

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
async function request<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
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
const StudioListSchema = z.object({ simulations: z.array(StudioSimulationSummarySchema) });

const post = (body: unknown, signal?: AbortSignal): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
  ...(signal ? { signal } : {}),
});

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
  listStudioSimulations: (signal?: AbortSignal) =>
    request('/api/demo/studio/simulations', StudioListSchema, signal ? { signal } : {}).then(
      (r) => r.simulations,
    ),
  getStudioSimulation: (id: string, signal?: AbortSignal) =>
    request(
      `/api/demo/studio/simulations/${encodeURIComponent(id)}`,
      SimulationSchema,
      signal ? { signal } : {},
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
