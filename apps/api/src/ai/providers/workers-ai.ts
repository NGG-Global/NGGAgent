import { approvedDataClassesFor } from '../catalog';
import { joinSystemMessages } from './http';
import { ProviderError } from '../types';
import type { AIProvider, ModelRequest, ProviderCapabilities, ProviderOutput } from '../types';

/** The Workers AI binding (`env.AI`). Calls are billed to the account's free daily allocation. */
export interface WorkersAiBinding {
  run(
    model: string,
    inputs: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
}

interface WorkersAiResult {
  response?: unknown;
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * Error messages from the binding carry numeric codes. The daily free allocation being used up
 * is account-wide; capacity errors are temporary.
 */
export function classifyWorkersAiError(error: unknown): ProviderError {
  const message = error instanceof Error ? error.message : String(error);
  // 3036: "You have used up your daily free allocation of 10,000 neurons" (resets 00:00 UTC).
  // On the Free plan the call fails instead of being billed; the allocation is account-wide.
  if (/3036|neuron|daily free allocation/i.test(message)) {
    return new ProviderError(
      'quota_exhausted',
      'workers-ai free allocation used up',
      msUntilUtcMidnight(),
      'provider',
    );
  }
  // 5035: the model requires a paid plan. Never retried, never worked around.
  if (/5035|paid plan|requires.*workers paid/i.test(message)) {
    return new ProviderError('bad_request', 'workers-ai model requires a paid plan');
  }
  if (/capacity|3040|429|rate limit|too many requests/i.test(message)) {
    return new ProviderError('rate_limited', 'workers-ai capacity exceeded');
  }
  if (/5007|no such model|not found/i.test(message)) {
    return new ProviderError('bad_request', 'workers-ai model not available');
  }
  if (/JSON Mode couldn't be met/i.test(message)) {
    return new ProviderError('invalid_response', 'workers-ai could not produce JSON');
  }
  if (/3007|timeout|timed out/i.test(message))
    return new ProviderError('timeout', 'workers-ai timed out');
  return new ProviderError('unavailable', 'workers-ai request failed');
}

function msUntilUtcMidnight(now = Date.now()): number {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next.getTime() - now;
}

/** Model responses come in two shapes: `{ response }` or OpenAI-style `{ choices }`. */
export function workersAiText(result: WorkersAiResult): string {
  const value = result.response ?? result.choices?.[0]?.message?.content;
  if (typeof value === 'string') return value;
  // With JSON mode some models return an object instead of a string.
  return value && typeof value === 'object' ? JSON.stringify(value) : '';
}

/** Cloudflare Workers AI through the account binding (no API key in the Worker). */
export class WorkersAiProvider implements AIProvider {
  readonly id = 'workers-ai';
  readonly kind = 'cloud-free-tier';
  readonly costTier = 'free';
  readonly approvedDataClasses = approvedDataClassesFor('workers-ai');
  readonly capabilities: ProviderCapabilities = {
    multiTurn: true,
    systemInstructions: true,
    // The binding can stream, but replies are validated whole (canary and output checks).
    streaming: false,
    jsonOutput: 'object',
    usageReporting: true,
    rateLimitHeaders: false,
  };

  constructor(private readonly ai: WorkersAiBinding) {}

  async generate(request: ModelRequest, signal: AbortSignal): Promise<ProviderOutput> {
    if (signal.aborted) throw new ProviderError('cancelled', 'workers-ai request was cancelled');
    let result: WorkersAiResult;
    try {
      const run = this.ai.run(request.model, {
        // Gemma-family chat templates have one system slot: send one system message.
        messages: joinSystemMessages(request.messages),
        max_tokens: request.maxOutputTokens,
        temperature: request.temperature,
        // JSON mode is supported by a listed subset of models and never with streaming.
        ...(request.responseFormat === 'json' ? { response_format: { type: 'json_object' } } : {}),
        // Thinking models (e.g. Gemma 4) otherwise spend the output budget on hidden reasoning.
        ...(request.reasoning === 'off'
          ? { chat_template_kwargs: { enable_thinking: false } }
          : {}),
      });
      // The binding does not take a signal: race it so the gateway's timeout and cancellation apply.
      result = (await Promise.race([
        run,
        new Promise<never>((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
        ),
      ])) as WorkersAiResult;
    } catch (error) {
      if (signal.aborted) {
        const reason: unknown = signal.reason;
        throw reason instanceof ProviderError
          ? reason
          : new ProviderError('cancelled', 'workers-ai request was cancelled');
      }
      throw classifyWorkersAiError(error);
    }
    const text = workersAiText(result);
    if (text.trim() === '')
      throw new ProviderError('invalid_response', 'workers-ai returned no text');
    return {
      text,
      model: request.model,
      simulated: false,
      usage:
        result.usage?.prompt_tokens !== undefined
          ? {
              inputTokens: result.usage.prompt_tokens,
              outputTokens: result.usage.completion_tokens ?? 0,
            }
          : undefined,
    };
  }
}
