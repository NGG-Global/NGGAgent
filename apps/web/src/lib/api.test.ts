import { describe, expect, it, vi } from 'vitest';
import { stubFetch } from '../test/fetch-stub';
import { healthDemo } from '../test/fixtures';
import { ApiRequestError, api } from './api';

describe('api client', () => {
  it('returns validated data', async () => {
    stubFetch({ 'GET /api/health': { body: healthDemo } });
    await expect(api.health()).resolves.toMatchObject({ mode: 'demo' });
  });

  it('maps API error payloads to typed errors with the request ID', async () => {
    stubFetch({
      'GET /api/demo/simulations/missing': {
        status: 404,
        body: {
          error: { code: 'not_found', message: 'Simulation not found', requestId: 'req-123' },
        },
      },
    });
    const error = await api.getDemoSimulation('missing').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ code: 'not_found', status: 404, requestId: 'req-123' });
  });

  it('rejects responses that do not match the contract', async () => {
    stubFetch({ 'GET /api/health': { body: { status: 'ok' } } });
    await expect(api.health()).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('reports network failures and proxy gateway errors as network errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api.health()).rejects.toMatchObject({ code: 'network_error' });

    stubFetch({ 'GET /api/health': { status: 502, body: 'Bad gateway' } });
    await expect(api.health()).rejects.toMatchObject({ code: 'network_error' });
  });

  it('encodes path parameters', async () => {
    const fetchMock = stubFetch({});
    await api.getDemoSimulation('a/../b').catch(() => undefined);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/demo/simulations/a%2F..%2Fb');
  });
});
