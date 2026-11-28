import { approvedDataClassesFor } from '../catalog';
import { ProviderError } from '../types';
import type {
  AIProvider,
  ModelRequest,
  ObservedRateLimit,
  ProviderCapabilities,
  ProviderFailureKind,
  ProviderOutput,
  StreamEvent,
} from '../types';
import { failureFrom, failureFromThrown, readSse, joinSystemMessages } from './http';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface OpenAiCompatibleOptions {
  /** Gemini only in the benchmark (Google's OpenAI-compatible endpoint); the Worker uses gemini.ts. */
  id: 'groq' | 'openrouter' | 'ollama' | 'gemini';
  kind: 'cloud-free-tier' | 'self-hosted';
  baseUrl: string;
  apiKey?: string | undefined;
  headers?: Readonly<Record<string, string>>;
  /** Provider-specific body fields (e.g. OpenRouter's provider routing preferences). */
  extraBody?: (request: ModelRequest) => Record<string, unknown>;
  /** Which JSON mode the endpoint supports. */
  jsonMode: 'object' | 'none';
  /** Name of the output-length field. */
  maxTokensField: 'max_tokens' | 'max_completion_tokens';
  readLimits?: (headers: Headers) => ObservedRateLimit | undefined;
  interpret429?: (body: string) => { kind: ProviderFailureKind; scope: 'model' | 'provider' };
  /** Rejects a model ID before any request (e.g. OpenRouter accepts only `:free` models). */
  acceptModel?: (model: string) => boolean;
  /** Checks a successful response before it is used (e.g. OpenRouter's free-only tripwire). */
  checkResponse?: (json: { model?: string; usage?: Record<string, unknown> }) => void;
  /** Body field for reasoning effort, where the API supports it. */
  reasoningField?: string;
  /** Join system messages into one (APIs not verified to keep several; see http.ts). */
  joinSystemMessages?: boolean;
  fetch?: FetchLike;
}

interface CompletionResponse {
  model?: string;
  choices?: { message?: { content?: unknown }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: unknown };
  error?: { message?: string; code?: number | string };
}

interface CompletionChunk {
  choices?: { delta?: { content?: unknown }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string };
}

/**
 * Adapter for OpenAI-compatible chat completion APIs (Groq, OpenRouter, Ollama). Sends only the
 * messages and generation settings: request metadata never leaves the Worker.
 */
export class OpenAiCompatibleProvider implements AIProvider {
  readonly id: OpenAiCompatibleOptions['id'];
  readonly kind: OpenAiCompatibleOptions['kind'];
  readonly costTier = 'free';
  readonly approvedDataClasses;
  readonly capabilities: ProviderCapabilities;
  private readonly fetcher: FetchLike;

  constructor(private readonly options: OpenAiCompatibleOptions) {
    this.id = options.id;
    this.kind = options.kind;
    this.approvedDataClasses = approvedDataClassesFor(options.id);
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
    this.capabilities = {
      multiTurn: true,
      systemInstructions: true,
      streaming: true,
      jsonOutput: options.jsonMode,
      usageReporting: true,
      rateLimitHeaders: options.readLimits !== undefined,
    };
  }

  private body(request: ModelRequest, stream: boolean): string {
    if (this.options.acceptModel && !this.options.acceptModel(request.model)) {
      throw new ProviderError('bad_request', `${this.id} model is not allowed`);
    }
    return JSON.stringify({
      model: request.model,
      messages: this.options.joinSystemMessages
        ? joinSystemMessages(request.messages)
        : request.messages.map(({ role, content }) => ({ role, content })),
      temperature: request.temperature,
      [this.options.maxTokensField]: request.maxOutputTokens,
      stream,
      ...(stream ? { stream_options: { include_usage: true } } : {}),
      ...(request.responseFormat === 'json' && this.options.jsonMode === 'object'
        ? { response_format: { type: 'json_object' } }
        : {}),
      ...(request.reasoning && request.reasoning !== 'off' && this.options.reasoningField
        ? { [this.options.reasoningField]: request.reasoning }
        : {}),
      ...(this.options.extraBody?.(request) ?? {}),
    });
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...(this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {}),
      ...this.options.headers,
    };
  }

  private async post(
    request: ModelRequest,
    stream: boolean,
    signal: AbortSignal,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.options.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        body: this.body(request, stream),
        signal,
      });
    } catch (error) {
      throw failureFromThrown(error, this.id, signal);
    }
    if (!response.ok) {
      throw await failureFrom(response, this.id, {
        observed: this.options.readLimits?.(response.headers),
        ...(this.options.interpret429 ? { interpret429: this.options.interpret429 } : {}),
      });
    }
    return response;
  }

  async generate(request: ModelRequest, signal: AbortSignal): Promise<ProviderOutput> {
    const response = await this.post(request, false, signal);
    const observed = this.options.readLimits?.(response.headers);
    let json: CompletionResponse;
    try {
      json = (await response.json()) as CompletionResponse;
    } catch (error) {
      throw signal.aborted
        ? failureFromThrown(error, this.id, signal)
        : new ProviderError(
            'invalid_response',
            `${this.id} returned malformed JSON`,
            undefined,
            'model',
            observed,
          );
    }
    if (json.error) {
      throw new ProviderError(
        'unavailable',
        `${this.id} returned an error`,
        undefined,
        'model',
        observed,
      );
    }
    this.options.checkResponse?.(json);
    const choice = json.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string' || content.trim() === '') {
      throw new ProviderError(
        'invalid_response',
        `${this.id} returned no text`,
        undefined,
        'model',
        observed,
      );
    }
    if (choice?.finish_reason === 'content_filter') {
      throw new ProviderError(
        'rejected',
        `${this.id} filtered the output`,
        undefined,
        'model',
        observed,
      );
    }
    return {
      text: content,
      model: json.model ?? request.model,
      simulated: false,
      usage:
        json.usage?.prompt_tokens !== undefined
          ? {
              inputTokens: json.usage.prompt_tokens,
              outputTokens: json.usage.completion_tokens ?? 0,
            }
          : undefined,
      observed,
      finishReason: choice?.finish_reason,
    };
  }

  async *stream(request: ModelRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const response = await this.post(request, true, signal);
    if (!response.body)
      throw new ProviderError('invalid_response', `${this.id} returned no stream`);
    let usage: StreamEvent & { type: 'done' } = { type: 'done' };
    for await (const data of readSse(response.body)) {
      if (data === '[DONE]') break;
      let chunk: CompletionChunk;
      try {
        chunk = JSON.parse(data) as CompletionChunk;
      } catch {
        throw new ProviderError('invalid_response', `${this.id} sent a malformed stream event`);
      }
      if (chunk.error) throw new ProviderError('unavailable', `${this.id} stream failed`);
      const delta = chunk.choices?.[0]?.delta?.content;
      if (typeof delta === 'string' && delta !== '') yield { type: 'delta', text: delta };
      const finish = chunk.choices?.[0]?.finish_reason;
      if (finish) usage = { ...usage, finishReason: finish };
      if (chunk.usage?.prompt_tokens !== undefined) {
        usage = {
          ...usage,
          usage: {
            inputTokens: chunk.usage.prompt_tokens,
            outputTokens: chunk.usage.completion_tokens ?? 0,
          },
        };
      }
    }
    yield usage;
  }
}
