import { approvedDataClassesFor } from '../catalog';
import { ProviderError } from '../types';
import type {
  AIProvider,
  ModelRequest,
  ProviderCapabilities,
  ProviderFailureKind,
  ProviderOutput,
  StreamEvent,
} from '../types';
import { failureFrom, failureFromThrown, parseDuration, readSse } from './http';
import type { FetchLike } from './openai-compatible';

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: unknown; thought?: boolean }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
  modelVersion?: string;
}

/**
 * A 429 from Gemini carries google.rpc details: QuotaFailure violations name the quota (per
 * minute or per day) and RetryInfo gives the delay. Daily quotas mean "spent until reset".
 */
export function interpretGemini429(body: string): {
  kind: ProviderFailureKind;
  scope: 'model' | 'provider';
  retryAfterMs?: number;
} {
  try {
    const parsed = JSON.parse(body) as {
      error?: {
        details?: { '@type'?: string; violations?: { quotaId?: string }[]; retryDelay?: string }[];
      };
    };
    const details = parsed.error?.details ?? [];
    const quotaIds = details
      .flatMap((detail) => detail.violations ?? [])
      .map((v) => v.quotaId ?? '');
    const retry = details.find((detail) => typeof detail.retryDelay === 'string')?.retryDelay;
    const daily = quotaIds.some((id) => /PerDay/i.test(id));
    return {
      kind: daily ? 'quota_exhausted' : 'rate_limited',
      scope: 'model',
      ...(retry ? { retryAfterMs: parseDuration(retry) } : {}),
    };
  } catch {
    return { kind: 'rate_limited', scope: 'model' };
  }
}

/** Gemini expects alternating user/model turns that begin with the user. */
export function toGeminiContents(request: ModelRequest) {
  const system = request.messages.filter((m) => m.role === 'system').map((m) => m.content);
  const contents: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];
  for (const message of request.messages) {
    if (message.role === 'system') continue;
    const role = message.role === 'assistant' ? 'model' : 'user';
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push({ text: message.content });
    else contents.push({ role, parts: [{ text: message.content }] });
  }
  if (contents[0]?.role === 'model') {
    // The character speaks first in a role-play; Gemini needs a user turn before it.
    contents.unshift({ role: 'user', parts: [{ text: '…' }] });
  }
  return {
    ...(system.length > 0 ? { systemInstruction: { parts: [{ text: system.join('\n\n') }] } } : {}),
    contents,
  };
}

/** Google Gemini API (API-key access; free tier only). */
export class GeminiProvider implements AIProvider {
  readonly id = 'gemini';
  readonly kind = 'cloud-free-tier';
  readonly costTier = 'free';
  readonly approvedDataClasses = approvedDataClassesFor('gemini');
  readonly capabilities: ProviderCapabilities = {
    multiTurn: true,
    systemInstructions: true,
    streaming: true,
    jsonOutput: 'schema',
    usageReporting: true,
    rateLimitHeaders: false,
  };
  private readonly fetcher: FetchLike;

  constructor(
    private readonly apiKey: string,
    fetcher?: FetchLike,
  ) {
    this.fetcher = fetcher ?? ((input, init) => fetch(input, init));
  }

  private async post(
    request: ModelRequest,
    stream: boolean,
    signal: AbortSignal,
  ): Promise<Response> {
    const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const url = `${BASE_URL}/models/${encodeURIComponent(request.model)}:${method}`;
    const body = {
      ...toGeminiContents(request),
      generationConfig: {
        // maxOutputTokens caps thinking and answer together on thinking models.
        maxOutputTokens: request.maxOutputTokens,
        // Temperature is not sent: newer Gemini models ignore it and Google has announced
        // that requests carrying it will be rejected in a future release.
        ...(request.reasoning && request.reasoning !== 'off'
          ? { thinkingConfig: { thinkingLevel: request.reasoning } }
          : {}),
        ...(request.responseFormat === 'json' ? { responseMimeType: 'application/json' } : {}),
      },
    };
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: 'POST',
        // The key goes in a header, never in the URL (URLs end up in logs).
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      throw failureFromThrown(error, this.id, signal);
    }
    if (!response.ok) {
      let retryFromBody: number | undefined;
      const failure = await failureFrom(response, this.id, {
        interpret429: (text) => {
          const result = interpretGemini429(text);
          retryFromBody = result.retryAfterMs;
          return result;
        },
      });
      if (retryFromBody !== undefined && failure.retryAfterMs === undefined) {
        throw new ProviderError(failure.kind, failure.message, retryFromBody, failure.scope);
      }
      throw failure;
    }
    return response;
  }

  private static text(json: GeminiResponse): string {
    return (json.candidates?.[0]?.content?.parts ?? [])
      .filter((part) => part.thought !== true && typeof part.text === 'string')
      .map((part) => part.text as string)
      .join('');
  }

  async generate(request: ModelRequest, signal: AbortSignal): Promise<ProviderOutput> {
    const response = await this.post(request, false, signal);
    let json: GeminiResponse;
    try {
      json = (await response.json()) as GeminiResponse;
    } catch (error) {
      throw signal.aborted
        ? failureFromThrown(error, this.id, signal)
        : new ProviderError('invalid_response', 'gemini returned malformed JSON');
    }
    if (json.promptFeedback?.blockReason)
      throw new ProviderError('rejected', 'gemini blocked the prompt');
    const finish = json.candidates?.[0]?.finishReason;
    if (finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT' || finish === 'BLOCKLIST') {
      throw new ProviderError('rejected', 'gemini blocked the output');
    }
    const text = GeminiProvider.text(json);
    if (text.trim() === '') throw new ProviderError('invalid_response', 'gemini returned no text');
    const usage = json.usageMetadata;
    return {
      text,
      model: json.modelVersion ?? request.model,
      simulated: false,
      usage:
        usage?.promptTokenCount !== undefined
          ? {
              inputTokens: usage.promptTokenCount,
              // Thinking tokens count toward the quota as output.
              outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
            }
          : undefined,
      finishReason: finish,
    };
  }

  async *stream(request: ModelRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const response = await this.post(request, true, signal);
    if (!response.body) throw new ProviderError('invalid_response', 'gemini returned no stream');
    let done: StreamEvent & { type: 'done' } = { type: 'done' };
    for await (const data of readSse(response.body)) {
      let json: GeminiResponse;
      try {
        json = JSON.parse(data) as GeminiResponse;
      } catch {
        throw new ProviderError('invalid_response', 'gemini sent a malformed stream event');
      }
      const text = GeminiProvider.text(json);
      if (text !== '') yield { type: 'delta', text };
      const finish = json.candidates?.[0]?.finishReason;
      if (finish) done = { ...done, finishReason: finish };
      const usage = json.usageMetadata;
      if (usage?.promptTokenCount !== undefined) {
        done = {
          ...done,
          usage: {
            inputTokens: usage.promptTokenCount,
            outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
          },
        };
      }
    }
    yield done;
  }
}
