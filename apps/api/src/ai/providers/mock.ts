import type { AiPurpose } from '@ngg/shared';
import { approvedDataClassesFor } from '../catalog';
import { ProviderError } from '../types';
import type { AIProvider, ChatRequest, ProviderOutput } from '../types';

export type MockResponder = (request: ChatRequest) => string;

export const MOCK_MODEL_ID = 'ngg-mock-deterministic-v1';

/**
 * Deterministic provider: the same request always yields the same output. It never leaves
 * the Worker, costs nothing and needs no credentials. Its output is always marked simulated.
 */
export class MockProvider implements AIProvider {
  readonly id = 'mock';
  readonly kind = 'deterministic-mock';
  readonly costTier = 'free';
  readonly approvedDataClasses = approvedDataClassesFor('mock');
  readonly capabilities = {
    multiTurn: true,
    systemInstructions: true,
    streaming: false,
    jsonOutput: 'object',
    usageReporting: false,
    rateLimitHeaders: false,
  } as const;

  constructor(private readonly responders: Partial<Record<AiPurpose, MockResponder>>) {}

  async generate(request: ChatRequest): Promise<ProviderOutput> {
    const responder = this.responders[request.purpose];
    if (!responder) {
      throw new ProviderError('rejected', `Mock provider has no responder for ${request.purpose}`);
    }
    return { text: responder(request), model: MOCK_MODEL_ID, simulated: true };
  }
}
