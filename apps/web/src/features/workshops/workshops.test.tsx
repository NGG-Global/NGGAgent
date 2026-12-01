import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  CapacityEstimate,
  HealthResponse,
  SessionResponse,
  Workshop,
  WorkshopDashboard,
  WorkshopVersionOption,
} from '@ngg/shared';
import { healthDemo } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const ORG = '00000000-0000-4000-8000-0000000000a1';
const SIM = '00000000-0000-4000-8000-0000000000b1';
const VERSION = '00000000-0000-4000-8000-0000000000c1';
const WS = '00000000-0000-4000-8000-0000000000d1';

const healthSupabase: HealthResponse = { ...healthDemo, auth: 'supabase', database: 'configured' };
const session: SessionResponse = {
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'creator@example.test',
    displayName: 'Noa Creator',
    isPlatformAdmin: false,
  },
  memberships: [
    { organizationId: ORG, slug: 'client-a', name: 'Fictional Client A', role: 'creator' },
  ],
  expiresAt: '2026-11-28T12:00:00.000Z',
};

const version: WorkshopVersionOption = {
  organizationId: ORG,
  simulationId: SIM,
  simulationTitle: 'שיחת משוב בדויה',
  versionId: VERSION,
  version: 2,
  maxTurns: 10,
  estimatedMinutes: 15,
  publishedAt: '2026-11-27T10:00:00.000Z',
};

const workshop = (overrides: Partial<Workshop> = {}): Workshop => ({
  id: WS,
  organizationId: ORG,
  status: 'open',
  name: 'סדנת משוב בדויה',
  versionId: VERSION,
  expectedParticipants: 20,
  maxSimultaneous: 8,
  expectedDurationMinutes: 15,
  maxTurns: 8,
  admissionPolicy: 'gradual',
  admissionRatePerMinute: 4,
  evaluationTiming: 'after_dialogue',
  startsAt: '2026-11-28T09:00:00.000Z',
  endsAt: '2026-11-28T12:00:00.000Z',
  requestBudget: 400,
  simulationId: SIM,
  simulationTitle: 'שיחת משוב בדויה',
  version: 2,
  versionMaxTurns: 10,
  admissionPaused: false,
  admitQuota: 0,
  evaluationsPaused: false,
  evaluationsReleasedAt: null,
  openedAt: '2026-11-28T09:00:00.000Z',
  closedAt: null,
  link: null,
  createdAt: '2026-11-27T10:00:00.000Z',
  ...overrides,
});

const dashboard = (overrides: Partial<WorkshopDashboard> = {}): WorkshopDashboard => ({
  generatedAt: '2026-11-28T10:00:00.000Z',
  workshop: workshop(),
  admission: { state: 'open', freeSlots: 0, admittedLastMinute: 2 },
  participants: { waiting: 3, active: 8, completed: 5, admitted: 13 },
  evaluations: { ready: 4, pending: 2, cancelled: 0 },
  service: {
    queue: { dialogue: 1, evaluation: 2, other: 0 },
    providers: [
      {
        modelKey: 'groq:openai/gpt-oss-120b',
        provider: 'groq',
        label: 'GPT-OSS 120B',
        health: 'ok',
        latencyP50Ms: 1800,
        latencyP95Ms: 4200,
        failureRate: 0,
        inFlight: 2,
        minuteRequestsRemaining: 20,
        dayRequestsRemaining: 700,
      },
    ],
    dayRequestsRemaining: 900,
    killSwitch: false,
  },
  budget: { used: 120, limit: 400, committed: 90 },
  ...overrides,
});

const estimate: CapacityEstimate = {
  generatedAt: '2026-11-28T10:00:00.000Z',
  demand: {
    averageRequestsPerMinute: 4.3,
    peakRequestsPerMinute: 8,
    evaluationPeakPerMinute: 2,
    dialogueRequests: 160,
    evaluationRequests: 20,
    totalRequests: 210,
    inputTokens: 700_000,
    outputTokens: 250_000,
    perTurn: { inputTokens: 4500, outputTokens: 1400 },
    perEvaluation: { inputTokens: 4000, outputTokens: 1400 },
  },
  supply: {
    dialoguePerMinute: 9.6,
    evaluationPerMinute: 1.9,
    dialogueToday: 500,
    evaluationToday: 60,
    safetyFactor: 0.6,
  },
  models: [
    {
      modelKey: 'groq:openai/gpt-oss-120b',
      provider: 'groq',
      label: 'GPT-OSS 120B',
      purposes: ['roleplay', 'evaluation'],
      configured: { rpm: 30, rpd: 1000, tpm: 8000, tpd: 200000, concurrency: 4 },
      observed: {
        dayRequests: 80,
        dayTokens: 300000,
        latencyP50Ms: 1800,
        latencyP95Ms: 4200,
        failureRate: 0,
        available: true,
      },
      estimated: { requestsPerMinute: 11.5, requestsToday: 560, tooLarge: false },
    },
  ],
  constraints: [
    { id: 'dialogue_per_minute', demand: 8, limit: 9.6, source: 'estimated', exceeded: false },
    {
      id: 'database_concurrent_sessions',
      demand: 10,
      limit: 8,
      source: 'configured',
      exceeded: true,
    },
  ],
  capacity: {
    simultaneousParticipants: 8,
    participantsToday: 40,
    binding: 'database_concurrent_sessions',
  },
  verdict: 'exceeds',
  warnings: ['single_provider', 'database_limit'],
  measurements: [
    { id: 'roleplay_input_tokens_groq', value: 2700, unit: 'tokens', measuredAt: '2026-11-28' },
  ],
};

const json = (body: unknown, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** A signed-in creator's API, recording every request with its body. */
function stubApi(overrides: Record<string, (init?: RequestInit) => Response> = {}) {
  const calls: { key: string; body: unknown }[] = [];
  const routes: Record<string, (init?: RequestInit) => Response> = {
    'GET /api/health': () => json(healthSupabase),
    'GET /api/auth/session': () => json(session),
    'GET /api/studio/workshops': () => json({ workshops: [workshop()] }),
    'GET /api/studio/workshops/versions': () => json({ versions: [version] }),
    'POST /api/studio/workshops/estimate': () => json(estimate),
    [`GET /api/studio/workshops/${WS}/dashboard`]: () => json(dashboard()),
    [`GET /api/studio/workshops/${WS}/estimate`]: () => json(estimate),
    ...overrides,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost');
    const key = `${init?.method ?? 'GET'} ${url.pathname}`;
    calls.push({
      key: `${key}${url.search}`,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
    });
    const route = routes[key];
    if (!route) throw new Error(`Unexpected request in test: ${key}`);
    return route(init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

describe('workshop mode (signed-in facilitators)', () => {
  it('lists real workshops and opens a dashboard', async () => {
    stubApi();
    const { router } = renderApp('/workshops');
    const table = await screen.findByRole('table', { name: 'רשימת הסדנאות' });
    expect(within(table).getByText('פתוחה')).toBeInTheDocument();
    expect(within(table).getByText('20 משתתפים, עד 8 בו-זמנית')).toBeInTheDocument();
    expect(screen.queryByText(/נתוני דוגמה/)).not.toBeInTheDocument();
    await userEvent.setup().click(within(table).getByRole('link', { name: 'סדנת משוב בדויה' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/workshops/${WS}`));
  });

  it('plans a workshop with a live capacity estimate, then opens its dashboard', async () => {
    const calls = stubApi({
      'POST /api/studio/workshops': () => json(workshop({ status: 'planned' }), 201),
    });
    const { router } = renderApp('/workshops/new');
    const user = userEvent.setup();
    expect(await screen.findByText(/ההערכה תופיע אחרי בחירת גרסה/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('שם הסדנה'), 'סדנת משוב בדויה');
    await user.selectOptions(screen.getByLabelText('גרסה שפורסמה'), VERSION);

    const summary = await screen.findByTestId('capacity-summary');
    expect(summary).toHaveTextContent('עד 8 משתתפים בשיחה בו-זמנית');
    expect(summary).toHaveTextContent('שיחות פעילות במקביל במסד הנתונים');
    expect(screen.getByText('חורג מהקיבולת')).toBeInTheDocument();
    // Configured, observed and estimated figures are labelled apart.
    expect(screen.getAllByText('מוגדר').length).toBeGreaterThan(0);
    expect(screen.getAllByText('מוערך').length).toBeGreaterThan(0);
    expect(screen.getByText(/סכום המכסות הנומינליות של הספקים אינו מבטיח/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'לפי ההערכה: 210' }));
    expect(screen.getByLabelText('תקציב בקשות AI לסדנה')).toHaveValue(210);
    await user.click(screen.getByRole('button', { name: 'יצירת הסדנה' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/workshops/${WS}`));
    const created = calls.find((c) => c.key === 'POST /api/studio/workshops');
    expect(created?.body).toMatchObject({
      organizationId: ORG,
      config: { name: 'סדנת משוב בדויה', versionId: VERSION, requestBudget: 210 },
    });
  });

  it('refuses a configuration with more simultaneous participants than expected ones', async () => {
    const calls = stubApi();
    renderApp('/workshops/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('שם הסדנה'), 'סדנה');
    await user.selectOptions(screen.getByLabelText('גרסה שפורסמה'), VERSION);
    const simultaneous = screen.getByLabelText('מרב משתתפים בשיחה בו-זמנית');
    await user.clear(simultaneous);
    await user.type(simultaneous, '40');
    await user.click(screen.getByRole('button', { name: 'יצירת הסדנה' }));
    expect(await screen.findByText('לא יותר ממספר המשתתפים הצפוי.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/studio/workshops')).toBe(false);
  });

  it('shows the live dashboard, labels service-wide figures and sends controls', async () => {
    const calls = stubApi({
      [`POST /api/studio/workshops/${WS}/controls`]: () =>
        json(workshop({ admissionPaused: true })),
    });
    renderApp(`/workshops/${WS}`);
    const user = userEvent.setup();
    expect(await screen.findByRole('heading', { name: 'סדנת משוב בדויה' })).toBeInTheDocument();
    expect(screen.getByText('120 מתוך 400')).toBeInTheDocument();
    expect(screen.getByText('נתוני כלל השירות, לא רק של הסדנה הזו')).toBeInTheDocument();
    expect(screen.getByText('GPT-OSS 120B')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'השהיית הכניסה' }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.key === `POST /api/studio/workshops/${WS}/controls`)?.body,
      ).toEqual({ action: 'pause_admissions' }),
    );
    // The budget cannot be set below what is used or reserved for conversations in progress.
    expect(screen.getByText(/לפחות 210/)).toBeInTheDocument();
  });

  it('asks before closing entry, and says conversations in progress continue', async () => {
    const calls = stubApi({
      [`POST /api/studio/workshops/${WS}/controls`]: () => json(workshop({ status: 'closed' })),
    });
    renderApp(`/workshops/${WS}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'סגירת הכניסה' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/שיחות שכבר התחילו ימשיכו עד סופן/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'סגירת הכניסה' }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.key === `POST /api/studio/workshops/${WS}/controls`)?.body,
      ).toEqual({ action: 'close' }),
    );
  });

  it('prepares pending feedback step by step while the page is open', async () => {
    let steps = 0;
    const calls = stubApi({
      [`POST /api/studio/workshops/${WS}/evaluations/process`]: () => {
        steps += 1;
        return json(
          steps === 1
            ? { processed: 1, failed: 0, pending: 1, retryAfterMs: 10 }
            : { processed: 1, failed: 0, pending: 0, retryAfterMs: 0 },
        );
      },
    });
    renderApp(`/workshops/${WS}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'הכנת המשוב הממתין' }));
    expect(await screen.findByText('הכנת המשוב הסתיימה.')).toBeInTheDocument();
    expect(calls.filter((c) => c.key.includes('/evaluations/process'))).toHaveLength(2);
  });

  it('creates a workshop link with an access code shown once', async () => {
    const calls = stubApi({
      [`POST /api/studio/workshops/${WS}/link`]: () =>
        json(
          {
            workshop: workshop({
              link: {
                id: '00000000-0000-4000-8000-0000000000e1',
                status: 'active',
                sessionsStarted: 0,
                requiresCode: true,
                requireSignIn: false,
              },
            }),
            url: `http://localhost/join/${'D'.repeat(43)}`,
            accessCode: 'WXYZ6789',
          },
          201,
        ),
    });
    renderApp(`/workshops/${WS}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'קוד גישה' }));
    await user.click(screen.getByRole('button', { name: 'יצירת קישור' }));
    expect(await screen.findByTestId('workshop-access-code')).toHaveTextContent('WXYZ6789');
    expect(screen.getByTestId('workshop-link')).toHaveTextContent('D'.repeat(43));
    expect(calls.find((c) => c.key.endsWith('/link'))?.body).toEqual({
      accessCode: true,
      requireSignIn: false,
    });
  });

  it('keeps labelled sample workshops in demo mode', async () => {
    stubApi({ 'GET /api/health': () => json(healthDemo) });
    renderApp('/workshops');
    expect(await screen.findByRole('heading', { name: 'סדנאות' })).toBeInTheDocument();
    expect(screen.getAllByText(/נתוני דוגמה/).length).toBeGreaterThan(0);
  });
});
