import { TEMPLATES } from '../src/templates';
import { evaluatorReply } from '../test/support/evaluator-output';
import type { SimClock } from './clock';
import { hashUnit } from './clock';

/**
 * Deterministic stand-ins for the deployed free-tier providers, behind the real adapters:
 * Groq (OpenAI-compatible HTTP), Gemini (its own HTTP format) and Workers AI (the `env.AI`
 * binding). Each provider has its own latency, its own hidden per-minute and per-day limits
 * (which may be lower than NGG's configured ceilings, as real free tiers can be) and optional
 * outages. Outcomes depend on the request and the simulated time, not on arrival order.
 */

export type ProviderName = 'groq' | 'gemini' | 'workers-ai';

export interface ProviderBehaviour {
  /** Simulated latency range in milliseconds, per purpose. */
  latency: { roleplay: [number, number]; evaluation: [number, number] };
  /** The provider's own per-minute request limit (simulated minutes). */
  actualRpm?: number;
  /** The provider's own daily request cap. */
  dailyCap?: number;
  /** Simulated minutes from the start during which every call fails. */
  outage?: { fromMinute: number; toMinute: number };
  /** Share of calls that fail with a server error (chosen by a hash of the request). */
  failureRate?: number;
}

export type CallOutcome = 'ok' | 'throttled' | 'quota' | 'outage' | 'failed';

export interface ProviderCall {
  provider: ProviderName;
  model: string;
  purpose: 'roleplay' | 'evaluation';
  outcome: CallOutcome;
  /** Simulated time of the call (ms since the start) and its simulated latency. */
  at: number;
  latencyMs: number;
  /** The marker of the participant message a roleplay call answers, for duplicate checks. */
  marker: string | null;
}

type Outcome =
  | { kind: 'ok'; content: string; promptChars: number }
  | { kind: 'throttled' | 'quota'; retryAfterSeconds: number }
  | { kind: 'outage' | 'failed' };

const CRITERIA = (TEMPLATES[0]?.definition.evaluation.criteria ?? []).map((c) => c.id);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

export class SimulatedProviders {
  readonly calls: ProviderCall[] = [];
  /** Every character reply a provider produced (to prove no reply was invented elsewhere). */
  readonly replies = new Set<string>();
  private readonly minute = new Map<ProviderName, number[]>();
  private readonly day = new Map<ProviderName, number>();

  constructor(
    private readonly clock: SimClock,
    private readonly behaviour: Partial<Record<ProviderName, ProviderBehaviour>>,
  ) {}

  /** The shared decision for every provider: limits, outages, latency, then a reply. */
  private async respond(
    provider: ProviderName,
    model: string,
    purpose: 'roleplay' | 'evaluation',
    messages: readonly { role: string; content: string }[],
  ): Promise<Outcome> {
    const behaviour = this.behaviour[provider];
    if (!behaviour) throw new Error(`Unexpected provider call in load test: ${provider}`);
    const text = messages.map((m) => m.content).join('\n');
    // Each participant message carries a unique marker (`ref p12t3`); the current message is
    // the last one in the prompt (history comes before it, platform rules carry none).
    const marker =
      purpose === 'roleplay' ? ([...text.matchAll(/ref (p\d+t\d+)/g)].at(-1)?.[1] ?? null) : null;
    const fingerprint = `${provider}:${model}|${text}`;
    const [low, high] = behaviour.latency[purpose];
    const latencyMs = Math.round(low + hashUnit(fingerprint) * (high - low));
    const at = this.clock.elapsed();
    const record = (outcome: CallOutcome) =>
      this.calls.push({ provider, model, purpose, outcome, at, latencyMs, marker });

    const minuteOfRun = at / 60_000;
    if (
      behaviour.outage &&
      minuteOfRun >= behaviour.outage.fromMinute &&
      minuteOfRun < behaviour.outage.toMinute
    ) {
      record('outage');
      await this.clock.sleep(300);
      return { kind: 'outage' };
    }
    const used = this.day.get(provider) ?? 0;
    if (behaviour.dailyCap !== undefined && used >= behaviour.dailyCap) {
      record('quota');
      const now = this.clock.now();
      const nextDay = Math.ceil((now + 1) / 86_400_000) * 86_400_000;
      return { kind: 'quota', retryAfterSeconds: Math.ceil((nextDay - now) / 1000) };
    }
    const window = (this.minute.get(provider) ?? []).filter((t) => this.clock.now() - t < 60_000);
    if (behaviour.actualRpm !== undefined && window.length >= behaviour.actualRpm) {
      record('throttled');
      const oldest = window[0] ?? this.clock.now();
      return {
        kind: 'throttled',
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + 60_000 - this.clock.now()) / 1000)),
      };
    }
    window.push(this.clock.now());
    this.minute.set(provider, window);
    this.day.set(provider, used + 1);

    await this.clock.sleep(latencyMs);
    if (
      behaviour.failureRate !== undefined &&
      hashUnit(`fail|${fingerprint}`) < behaviour.failureRate
    ) {
      record('failed');
      return { kind: 'failed' };
    }
    record('ok');
    if (purpose === 'evaluation') {
      return {
        kind: 'ok',
        content: evaluatorReply(messages, CRITERIA, 4),
        promptChars: text.length,
      };
    }
    // About 220 characters, the reply length the capacity estimator assumes.
    const reply = `תשובה מדומה ${Math.floor(hashUnit(fingerprint) * 1e9)}: אני מבינה שזה חשוב לך, אבל בשבועות האחרונים היה עומס גדול וקשה לי לעמוד בכל המשימות. אפשר לפרט מה בדיוק מפריע לך, ומה לדעתך היה עוזר לי להשתפר? גם אני רוצה שנמצא דרך לעבוד טוב יותר יחד.`;
    this.replies.add(reply);
    return {
      kind: 'ok',
      content: `${reply}\n<<STATE>> {"d":{},"reveal":"","note":"","end":"none"}`,
      promptChars: text.length,
    };
  }

  /** Groq and Gemini over HTTP, in their own formats. */
  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const host = new URL(url).host;
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (host === 'api.groq.com') {
      const request = body as {
        model: string;
        messages: { role: string; content: string }[];
        response_format?: { type: string };
      };
      const purpose = request.response_format?.type === 'json_object' ? 'evaluation' : 'roleplay';
      const outcome = await this.respond('groq', request.model, purpose, request.messages);
      if (outcome.kind === 'ok') {
        return json({
          model: request.model,
          choices: [{ message: { content: outcome.content }, finish_reason: 'stop' }],
          usage: {
            prompt_tokens: Math.ceil(outcome.promptChars / 2.5),
            completion_tokens: Math.ceil(outcome.content.length / 2.5),
          },
        });
      }
      return httpFailure(outcome);
    }
    if (host === 'generativelanguage.googleapis.com') {
      const model = decodeURIComponent(/models\/([^:]+):/.exec(url)?.[1] ?? 'gemini');
      const request = body as {
        systemInstruction?: { parts: { text: string }[] };
        contents: { role: string; parts: { text: string }[] }[];
        generationConfig?: { responseMimeType?: string };
      };
      const messages = [
        ...(request.systemInstruction?.parts ?? []).map((p) => ({
          role: 'system',
          content: p.text,
        })),
        ...request.contents.flatMap((c) => c.parts.map((p) => ({ role: c.role, content: p.text }))),
      ];
      const purpose =
        request.generationConfig?.responseMimeType === 'application/json'
          ? 'evaluation'
          : 'roleplay';
      const outcome = await this.respond('gemini', model, purpose, messages);
      if (outcome.kind === 'ok') {
        return json({
          candidates: [{ content: { parts: [{ text: outcome.content }] }, finishReason: 'STOP' }],
          usageMetadata: {
            promptTokenCount: Math.ceil(outcome.promptChars / 2.5),
            candidatesTokenCount: Math.ceil(outcome.content.length / 2.5),
          },
        });
      }
      return httpFailure(outcome);
    }
    throw new Error(`Unexpected provider call in load test: ${host}`);
  };

  /** Workers AI through its binding: failures are thrown with the platform's messages. */
  binding = {
    run: async (model: string, inputs: Record<string, unknown>): Promise<unknown> => {
      const messages = (inputs.messages ?? []) as { role: string; content: string }[];
      const purpose = inputs.response_format ? 'evaluation' : 'roleplay';
      const outcome = await this.respond('workers-ai', model, purpose, messages);
      switch (outcome.kind) {
        case 'ok':
          return {
            response: outcome.content,
            usage: {
              prompt_tokens: Math.ceil(outcome.promptChars / 2.5),
              completion_tokens: Math.ceil(outcome.content.length / 2.5),
            },
          };
        case 'quota':
          throw new Error('3036: You have used up your daily free allocation of 10,000 neurons');
        case 'throttled':
          throw new Error('3040: Capacity temporarily exceeded, please try again (rate limit)');
        default:
          throw new Error('5000: Internal server error');
      }
    },
  };
}

function httpFailure(outcome: Exclude<Outcome, { kind: 'ok' }>): Response {
  switch (outcome.kind) {
    case 'throttled':
    case 'quota':
      return json(
        {
          error: {
            message:
              outcome.kind === 'quota' ? 'daily request limit reached' : 'rate limit reached',
          },
        },
        429,
        { 'retry-after': String(outcome.retryAfterSeconds) },
      );
    case 'outage':
      return json({ error: { message: 'service unavailable' } }, 503);
    default:
      return json({ error: { message: 'internal error' } }, 500);
  }
}
