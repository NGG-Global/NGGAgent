import type { AiPurpose, DataClassification, ModelPreference, ProviderId } from '@ngg/shared';
import { privacyClassFor } from './catalog';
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
}

export interface RoutedCandidate extends Candidate {
  profile: ModelProfile;
  maxOutputTokens: number;
}

/**
 * Conservative token estimate. Hebrew text often costs more tokens per character than English,
 * so two characters per token over-reserves rather than under-reserves.
 */
export function estimateTokens(messages: readonly ChatMessage[]): number {
  const chars = messages.reduce((sum, message) => sum + message.content.length, 0);
  return Math.ceil(chars / 2) + 8 * messages.length;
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
