import { LIMITS } from '@ngg/shared';
import type {
  AppMode,
  CharacterState,
  EngineState,
  GenerationInfo,
  SessionCompletion,
  SimulationDefinition,
  TurnRequest,
  TurnResponse,
} from '@ngg/shared';
import type { AIGateway, GenerateOptions } from '../ai/gateway';
import type { ChatRequest, TokenUsage } from '../ai/types';
import { AppError } from '../http/errors';
import { compileTurn } from './compiler';
import type { TranscriptMessage } from './compiler';
import {
  cleanCharacterReply,
  containsCanary,
  createCanary,
  createLeakDetector,
  detectInjectionSignals,
  normalizeLearnerText,
} from './guardrails';
import type { PromptExcerpt } from './knowledge-prompt';
import {
  applyProposal,
  characterStateOf,
  completionAfterTurn,
  enabledKeys,
  reconcileState,
  splitReply,
  timeLimitReached,
  usableStages,
  visiblePrefixLength,
} from './state';
import type { Rejection } from './state';

/** A simulation the engines can run: its id and its builder definition. */
export interface RuntimeSimulation {
  id: string;
  definition: SimulationDefinition;
}

export function maxTurnsOf(simulation: RuntimeSimulation | SimulationDefinition): number {
  const definition = 'definition' in simulation ? simulation.definition : simulation;
  return definition.advanced.maxTurns ?? 2;
}

export interface EngineTurnInput {
  /** The conversation so far, starting with the opening message. */
  history: readonly TranscriptMessage[];
  /** The participant's message as received (normalised here). */
  message: string;
  state: EngineState;
  elapsedMinutes: number;
}

export interface EngineTurnContext {
  mode: AppMode;
  /** Keeps one conversation on one model while it stays healthy (consistent voice). */
  affinityKey?: string;
  /** Scheduling and idempotency for live providers (priority, budgets, request key, signal). */
  routing?: Omit<GenerateOptions, 'accept' | 'preference' | 'onText' | 'onAttempt'>;
  /** Excerpts retrieved from the character's knowledge bases only (never evaluator-only ones). */
  knowledge?: readonly PromptExcerpt[];
  /** Verbatim history window (messages after the opening one). */
  historyWindow?: number;
  /** A creator's rehearsal: NGG's own content (see ChatRequest.nggAuthored). */
  nggAuthored?: boolean;
  /** Streaming: called with text the participant may see, as it grows. */
  onDelta?: (text: string) => void;
  /** Streaming: the text shown so far must be discarded (another model takes over). */
  onReset?: () => void;
}

export interface EngineTurnResult {
  reply: string;
  state: EngineState;
  characterState: CharacterState;
  turnIndex: number;
  turnsRemaining: number;
  completion: SessionCompletion | null;
  generation: GenerationInfo;
  diagnostics: {
    rejected: Rejection[];
    omittedMessages: number;
    estimatedInputTokens: number;
    flagged: boolean;
    usage?: TokenUsage | undefined;
  };
}

/** Holds back a possible beginning of the canary at the end of streamed text. */
function withoutCanaryTail(text: string, canary: string): string {
  for (let keep = Math.min(canary.length - 1, text.length); keep > 0; keep -= 1) {
    if (canary.startsWith(text.slice(-keep))) return text.slice(0, text.length - keep);
  }
  return text;
}

/**
 * One exchange: compile the prompt, generate the reply and the state proposal in a single call,
 * validate both, and decide whether the conversation ends. The caller persists the result.
 */
export async function generateTurn(
  gateway: AIGateway,
  simulation: RuntimeSimulation,
  input: EngineTurnInput,
  context: EngineTurnContext,
): Promise<EngineTurnResult> {
  const { definition } = simulation;
  const learnerTurnsSoFar = input.history.filter((m) => m.role === 'learner').length;
  const turnIndex = learnerTurnsSoFar + 1;
  const maxTurns = maxTurnsOf(simulation);
  if (turnIndex > maxTurns) {
    throw new AppError('conflict', `This simulation allows at most ${maxTurns} participant turns`);
  }
  if (timeLimitReached(definition, input.elapsedMinutes)) {
    throw new AppError('conflict', 'The time limit of this conversation has been reached');
  }
  const message = normalizeLearnerText(input.message);
  if (message.length === 0) throw new AppError('validation_failed', 'Message is empty');

  const signals = detectInjectionSignals(message);
  const flagged = signals.length > 0;
  if (flagged) {
    // Signal types only: participant text is never written to logs.
    console.warn(
      JSON.stringify({ event: 'prompt_injection_signal', simulationId: simulation.id, signals }),
    );
  }

  const state = reconcileState(definition, input.state);
  const limit = definition.dynamics.completion.timeLimitMinutes;
  const canary = createCanary();
  const compiled = compileTurn({
    definition,
    state,
    history: input.history,
    message,
    turn: {
      index: turnIndex,
      max: maxTurns,
      minutesLeft: limit === null ? null : limit - input.elapsedMinutes,
    },
    knowledge: context.knowledge ?? [],
    canary,
    ...(context.historyWindow !== undefined ? { historyWindow: context.historyWindow } : {}),
  });

  const nextStage = usableStages(definition).find((s) => !state.disclosed.includes(s.id));
  const { completion } = definition.dynamics;
  const chatRequest: ChatRequest = {
    purpose: 'roleplay',
    dataClassification: definition.general.dataClassification,
    responseFormat: 'text',
    maxOutputTokens: compiled.maxOutputTokens,
    temperature: 0.7,
    messages: compiled.messages,
    ...(context.affinityKey ? { affinityKey: context.affinityKey } : {}),
    ...(context.nggAuthored ? { nggAuthored: true } : {}),
    language: definition.character.language,
    // In-process hints for the deterministic mock only; adapters never forward metadata.
    metadata: {
      simulationId: simulation.id,
      stance: characterStateOf(state),
      state: JSON.stringify(state.variables),
      keys: enabledKeys(definition).join(','),
      step: definition.dynamics.maxStepPerTurn,
      nextStage: nextStage?.id ?? '',
      mayEnd: completion.characterMayEnd && turnIndex >= completion.minTurnsBeforeEnd,
      turnIndex,
      final: turnIndex >= maxTurns,
      flagged,
    },
  };

  const name = definition.character.name.trim();
  const leaks = createLeakDetector(compiled.protectedText);
  let shown = '';
  let halted = false;
  const result = await gateway.generate(chatRequest, {
    ...context.routing,
    preference: definition.advanced.characterModel,
    accept: (text) => {
      const { reply } = splitReply(text);
      return reply.trim().length > 0 && !containsCanary(text, canary) && !leaks(reply);
    },
    ...(context.onDelta
      ? {
          onAttempt: (attempt: number) => {
            if (attempt > 1 && shown !== '') context.onReset?.();
            shown = '';
            halted = false;
          },
          onText: (text: string) => {
            // Suspicious output is not shown; the whole reply is validated before it is stored.
            if (halted || containsCanary(text, canary) || leaks(text)) {
              halted = true;
              return;
            }
            const visible = withoutCanaryTail(text.slice(0, visiblePrefixLength(text)), canary);
            const cleaned = visible.replace(new RegExp(`^\\s*${escapeRegExp(name)}\\s*:\\s*`), '');
            if (cleaned.length > shown.length && cleaned.startsWith(shown)) {
              context.onDelta?.(cleaned.slice(shown.length));
              shown = cleaned;
            }
          },
        }
      : {}),
  });

  const parsed = splitReply(result.text);
  const reply = cleanCharacterReply(parsed.reply, name, LIMITS.characterMessageMaxChars);
  const applied = applyProposal(definition, state, parsed.proposal, {
    turn: turnIndex,
    learnerTurns: turnIndex,
    flagged,
  });
  const ending = completionAfterTurn(definition, {
    state: applied.state,
    end: applied.end,
    learnerTurns: turnIndex,
    maxTurns,
    elapsedMinutes: input.elapsedMinutes,
  });

  // Counts and codes only: no participant text, prompts or replies.
  console.warn(
    JSON.stringify({
      event: 'roleplay_turn',
      simulationId: simulation.id,
      turn: turnIndex,
      provider: result.provider,
      stateLine: parsed.proposal !== null,
      rejected: applied.rejected,
      omittedMessages: compiled.stats.omittedMessages,
      estimatedInputTokens: compiled.stats.estimatedInputTokens,
      completion: ending?.reason ?? null,
    }),
  );

  return {
    reply,
    state: applied.state,
    characterState: characterStateOf(applied.state),
    turnIndex,
    turnsRemaining: Math.max(0, maxTurns - turnIndex),
    completion: ending,
    generation: {
      mode: context.mode,
      provider: result.provider,
      model: result.model,
      simulated: result.simulated,
    },
    diagnostics: {
      rejected: applied.rejected,
      omittedMessages: compiled.stats.omittedMessages,
      estimatedInputTokens: compiled.stats.estimatedInputTokens,
      flagged,
      usage: result.usage,
    },
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A turn for callers that hold the conversation themselves (builder rehearsals and the demo
 * participant): the history comes with the request, the state too when the caller has it.
 * Participant-facing callers leave `includeState` off.
 */
export async function runTurn(
  gateway: AIGateway,
  simulation: RuntimeSimulation,
  request: TurnRequest & { state?: EngineState | undefined; elapsedMinutes?: number | undefined },
  context: EngineTurnContext & { includeState?: boolean },
): Promise<TurnResponse> {
  const opening = simulation.definition.character.openingMessage.trim();
  const history: TranscriptMessage[] =
    request.history[0]?.role === 'character'
      ? [...request.history]
      : [{ role: 'character', content: opening }, ...request.history];
  const result = await generateTurn(
    gateway,
    simulation,
    {
      history,
      message: request.message,
      state: request.state ?? reconcileState(simulation.definition, undefined),
      elapsedMinutes: request.elapsedMinutes ?? 0,
    },
    context,
  );
  return {
    reply: result.reply,
    characterState: result.characterState,
    turnIndex: result.turnIndex,
    turnsRemaining: result.turnsRemaining,
    generation: result.generation,
    completion: result.completion,
    ...(context.includeState ? { state: result.state } : {}),
  };
}
