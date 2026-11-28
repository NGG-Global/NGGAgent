import type { DataClassification, ProviderId, ProviderKind, ProviderStatus } from '@ngg/shared';
import type { AppConfig } from '../config';

/**
 * How a provider treats prompts and outputs on the tier NGG uses. Conversations never fail over
 * between different policies. Verified against the providers' terms on 2026-11-27
 * (docs/AI_PROVIDERS.md lists the sources).
 */
export type PrivacyClass =
  /** Inputs not used for training; no retention beyond abuse logs (Groq, Workers AI). */
  | 'no-training'
  /** Free tier: the provider may use inputs and outputs to improve products, with human review (Gemini). */
  | 'free-tier-review'
  /** Depends on the upstream endpoint; free endpoints may log or train (OpenRouter). */
  | 'upstream-dependent'
  /** Runs on infrastructure NGG controls (Ollama). */
  | 'self-hosted'
  /** Deterministic, nothing leaves the Worker. */
  | 'local';

interface ProviderDescriptor {
  id: ProviderId;
  kind: ProviderKind;
  privacy: PrivacyClass;
  /**
   * Default data approval. Only fictional content may go to external free tiers until NGG
   * completes a data-protection review. Free-tier terms differ by provider (see
   * docs/KNOWN_LIMITATIONS.md); for example, Gemini's unpaid-tier terms allow human review
   * of prompts. Changing an approval is a reviewed code change, not a runtime setting.
   */
  approvedDataClasses: readonly DataClassification[];
}

export const PROVIDER_CATALOG: readonly ProviderDescriptor[] = [
  {
    id: 'mock',
    kind: 'deterministic-mock',
    privacy: 'local',
    approvedDataClasses: ['fictional', 'internal', 'personal'],
  },
  {
    id: 'gemini',
    kind: 'cloud-free-tier',
    privacy: 'free-tier-review',
    approvedDataClasses: ['fictional'],
  },
  {
    id: 'groq',
    kind: 'cloud-free-tier',
    privacy: 'no-training',
    approvedDataClasses: ['fictional'],
  },
  {
    id: 'workers-ai',
    kind: 'cloud-free-tier',
    privacy: 'no-training',
    approvedDataClasses: ['fictional'],
  },
  {
    id: 'openrouter',
    kind: 'cloud-free-tier',
    privacy: 'upstream-dependent',
    approvedDataClasses: ['fictional'],
  },
  { id: 'ollama', kind: 'self-hosted', privacy: 'self-hosted', approvedDataClasses: ['fictional'] },
];

export function privacyClassFor(id: ProviderId): PrivacyClass {
  return PROVIDER_CATALOG.find((entry) => entry.id === id)?.privacy ?? 'upstream-dependent';
}

/**
 * Whether a provider may receive text written by people outside NGG (participants' messages,
 * and transcripts that contain them). Such text can carry personal details whatever the
 * simulation's classification, so it goes only to providers that neither train on nor review
 * content. Gemini's unpaid tier allows both and its terms ask that no personal information be
 * submitted (docs/RELEASE_REPORT.md); it stays available for NGG-authored rehearsal content.
 */
export function mayReceiveParticipantText(id: ProviderId): boolean {
  const privacy = privacyClassFor(id);
  return privacy === 'no-training' || privacy === 'self-hosted' || privacy === 'local';
}

export function approvedDataClassesFor(id: ProviderId): readonly DataClassification[] {
  return PROVIDER_CATALOG.find((entry) => entry.id === id)?.approvedDataClasses ?? [];
}

/** Public status for the health endpoint. Reports presence of credentials, never values. */
export function describeProviders(
  config: AppConfig,
  implemented: ReadonlySet<ProviderId>,
): ProviderStatus[] {
  return PROVIDER_CATALOG.map((entry) => {
    const isImplemented = implemented.has(entry.id);
    const configured = config.credentialsPresent[entry.id];
    const inOrder =
      config.mode === 'demo' ? entry.id === 'mock' : config.providerOrder.includes(entry.id);
    return {
      id: entry.id,
      kind: entry.kind,
      implemented: isImplemented,
      configured,
      enabled: isImplemented && configured && inOrder,
      approvedDataClasses: [...entry.approvedDataClasses],
    };
  });
}

/** Providers the gateway would actually try, in order: demo mode uses the mock provider only. */
export function effectiveProviderOrder(
  config: AppConfig,
  implemented: ReadonlySet<ProviderId>,
): ProviderId[] {
  if (config.mode === 'demo') return ['mock'];
  return config.providerOrder.filter((id) => implemented.has(id) && config.credentialsPresent[id]);
}
