import type { AiPurpose, DataClassification, ModelPreference, ProviderId } from '@ngg/shared';
import { mayReceiveParticipantText, privacyClassFor } from './catalog';
import type { Candidate } from './coordinator/core';
import type { ModelProfile } from './settings';
import type { AIProvider, ChatMessage } from './types';

export interface RouteRequest {
  purpose: AiPurpose;
  dataClassification: DataClassification;
  responseFormat: 'text' | 'json';
  language?: 'he' | 'en' | undefined;
  messages: readonly ChatMessage[];
  maxOutputTokens: number;
  preference?: ModelPreference | undefined;
  /** Only NGG's own content; otherwise participants' text (see ChatRequest.nggAuthored). */
  nggAuthored?: boolean | undefined;
}

export interface RoutedCandidate extends Candidate {
  profile: ModelProfile;
  maxOutputTokens: number;
}

/**
 * Conservative token estimate, by script: Hebrew and other non-Latin text at two characters per
 * token, Latin text, digits and JSON punctuation at three (English usually takes about four).
 * Measured on 2026-11-28 against Groq's reported usage for a role-play turn (about 2,700 input
 * tokens), this estimates about 3,200-3,300: it still over-reserves, but no longer by so much
 * that an evaluation prompt (mostly English instructions) cannot fit a model's per-minute limit.
 * Reservations are reconciled with the provider's reported usage after each call.
 */
export function estimateTokens(messages: readonly ChatMessage[]): number {
  let latin = 0;
  let other = 0;
  for (const message of messages) {
    for (let i = 0; i < message.content.length; i += 1) {
      if (message.content.charCodeAt(i) < 128) latin += 1;
      else other += 1;
    }
  }
  return Math.ceil(latin / 3 + other / 2) + 8 * messages.length;
}

/** Failover stays within one group: the same privacy policy and the same quality tier. */
export function compatibilityGroup(profile: ModelProfile): string {
  return `${privacyClassFor(profile.provider)}/${profile.tier}`;
}

/**
 * Approved models that can serve a request, ranked. Capacity, health, cooldowns, measured
 * latency and session affinity are applied atomically by the coordinator at reservation time.
 */
export function routeCandidates(
  models: readonly ModelProfile[],
  providers: ReadonlyMap<ProviderId, AIProvider>,
  order: readonly ProviderId[],
  request: RouteRequest,
): RoutedCandidate[] {
  const inputTokens = estimateTokens(request.messages);
  const preference = request.preference ?? 'balanced';
  return models
    .filter((profile) => {
      const provider = providers.get(profile.provider);
      if (!provider) return false;
      if (!profile.purposes.includes(request.purpose)) return false;
      if (!provider.approvedDataClasses.includes(request.dataClassification)) return false;
      if (!request.nggAuthored && !mayReceiveParticipantText(profile.provider)) return false;
      if (
        request.responseFormat === 'json' &&
        (!profile.json || provider.capabilities.jsonOutput === 'none')
      )
        return false;
      if (request.language === 'he' && profile.hebrew === 'limited') return false;
      return (
        inputTokens +
          Math.min(request.maxOutputTokens, profile.maxOutputTokens) +
          (profile.reasoningTokens ?? 0) <=
        profile.contextTokens
      );
    })
    .map((profile) => {
      let rank = order.indexOf(profile.provider) * 10;
      if (request.language === 'he' && profile.hebrew === 'strong') rank -= 3;
      if (preference === 'quality' && profile.tier === 'advanced') rank -= 5;
      if (preference === 'speed' && profile.tier === 'standard') rank -= 5;
      // The reasoning allowance goes on top of the reply budget and counts toward NGG's limits.
      const maxOutputTokens =
        Math.min(request.maxOutputTokens, profile.maxOutputTokens) + (profile.reasoningTokens ?? 0);
      return {
        profile,
        modelKey: profile.key,
        group: compatibilityGroup(profile),
        rank,
        inputTokens,
        outputTokens: maxOutputTokens,
        maxOutputTokens,
      };
    })
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
}
