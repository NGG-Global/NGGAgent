import type { DataClassification, ProviderId, ProviderKind, ProviderStatus } from '@ngg/shared';
import type { AppConfig } from '../config';

interface ProviderDescriptor {
  id: ProviderId;
  kind: ProviderKind;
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
    approvedDataClasses: ['fictional', 'internal', 'personal'],
  },
  { id: 'gemini', kind: 'cloud-free-tier', approvedDataClasses: ['fictional'] },
  { id: 'groq', kind: 'cloud-free-tier', approvedDataClasses: ['fictional'] },
  { id: 'workers-ai', kind: 'cloud-free-tier', approvedDataClasses: ['fictional'] },
  { id: 'openrouter', kind: 'cloud-free-tier', approvedDataClasses: ['fictional'] },
  { id: 'ollama', kind: 'self-hosted', approvedDataClasses: ['fictional'] },
];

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
