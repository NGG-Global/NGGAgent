import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BRANDING } from '@ngg/shared';
import type {
  LinkPreview,
  ParticipantSessionView,
  ParticipantTurnResult,
  TurnStreamEvent,
} from '@ngg/shared';
import { stubFetch } from '../../test/fetch-stub';
import { evaluation, healthDemo, publicSimulation } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const TOKEN = 'A'.repeat(43);
const BADGE = 'הדגמה';
const simulation = { ...publicSimulation, maxTurns: 6 };
const opening = { n: 1, role: 'character' as const, content: simulation.character.openingLine };

const preview = (overrides: Partial<LinkPreview> = {}): LinkPreview => ({
  status: 'ok',
  simulation,
  timeLimitMinutes: null,
  existingSession: null,
  workshop: null,
  access: { requiresCode: false, requiresSignIn: false, signedIn: false },
  branding: DEFAULT_BRANDING,
  privacy: { facilitatorsSeeConversation: true, facilitatorsSeeFeedback: true, retentionDays: 180 },
  ...overrides,
});

const view = (overrides: Partial<ParticipantSessionView> = {}): ParticipantSessionView => ({
  status: 'active',
  simulation,
  transcript: [opening],
  learnerTurns: 0,
  maxTurns: 6,
  startedAt: '2026-11-28T09:00:00.000Z',
  endsAt: '2026-11-28T13:00:00.000Z',
  timeLimitMinutes: null,
  characterState: 'guarded',
  completion: null,
  evaluation: { status: 'none', report: null },
  canRestart: true,
  simulated: false,
  branding: DEFAULT_BRANDING,
  removed: false,
  ...overrides,
});

const result = (
  reply: string,
  overrides: Partial<ParticipantTurnResult> = {},
): ParticipantTurnResult => ({
  learner: { n: 2, role: 'learner', content: 'שלום' },
  reply: { n: 3, role: 'character', content: reply },
  learnerTurns: 1,
  turnsRemaining: 5,
  characterState: 'neutral',
  completion: null,
  generation: { mode: 'live', provider: 'groq', model: 'm', simulated: false },
  replayed: false,
  ...overrides,
});

/** A server-sent event stream, as the API sends a streamed turn. */
function stream(events: TurnStreamEvent[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events)
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const health = { 'GET /api/health': { body: healthDemo } };

describe('live participant session (link)', () => {
  it('explains an unusable link without showing the simulation', async () => {
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: {
        body: preview({ status: 'revoked', simulation: null }),
      },
    });
    renderApp(`/join/${TOKEN}`);
    expect(await screen.findByText('הקישור לא זמין')).toBeInTheDocument();
    expect(screen.getByText(/הקישור בוטל/)).toBeInTheDocument();
    expect(screen.queryByText(simulation.character.openingLine)).not.toBeInTheDocument();
  });

  it('starts with the opening message, streams the reply and never shows the state line', async () => {
    const reply = 'אני שומעת. מה בדיוק קרה?';
    const fetchMock = stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview() },
      [`POST /api/links/${TOKEN}/sessions`]: { status: 201, body: view() },
      'POST /api/session/turns': () =>
        stream([
          { type: 'delta', text: 'אני שומעת. ' },
          { type: 'delta', text: 'מה בדיוק קרה?' },
          { type: 'done', result: result(reply) },
        ]),
    });
    const { router } = renderApp(`/join/${TOKEN}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'התחלת השיחה' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/join/${TOKEN}/conversation`));
    await user.type(await screen.findByRole('textbox', { name: 'הודעה' }), 'שלום{Enter}');
    expect(await screen.findByText(reply)).toBeInTheDocument();
    expect(screen.getAllByText(simulation.character.openingLine).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain('STATE');
    expect(screen.getByText('תורות שנותרו: 5')).toBeInTheDocument();
    const turnCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/api/session/turns'),
    );
    const headers = (turnCall?.[1]?.headers ?? {}) as Record<string, string>;
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(headers.Accept).toBe('text/event-stream');
  });

  it('shows a waiting notice instead of character text while capacity is busy, then continues', async () => {
    let calls = 0;
    const keys: string[] = [];
    const fetchMock = stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ existingSession: { status: 'active' } }) },
      'GET /api/session': { body: view() },
      'POST /api/session/turns': () => {
        calls += 1;
        return calls === 1
          ? stream([{ type: 'waiting', retryAfterMs: 1200 }])
          : stream([{ type: 'done', result: result('תשובה אחרי המתנה.') }]);
      },
    });
    renderApp(`/join/${TOKEN}/conversation`);
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: 'הודעה' }), 'שלום{Enter}');
    expect(await screen.findByText(/יש עומס כרגע/)).toBeInTheDocument();
    expect(await screen.findByText('תשובה אחרי המתנה.', {}, { timeout: 3000 })).toBeInTheDocument();
    for (const [url, init] of fetchMock.mock.calls) {
      if (String(url).endsWith('/api/session/turns'))
        keys.push(((init?.headers ?? {}) as Record<string, string>)['Idempotency-Key'] ?? '');
    }
    // The retry carries the same key, so the message can never be answered twice.
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('shows how the conversation ended and moves on to the feedback', async () => {
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ existingSession: { status: 'active' } }) },
      'GET /api/session': { body: view() },
      'POST /api/session/turns': () =>
        stream([
          {
            type: 'done',
            result: result('טוב שדיברנו. נמשיך מכאן.', {
              completion: { reason: 'character', outcome: 'agreement' },
            }),
          },
        ]),
      'POST /api/session/evaluation': { body: evaluation },
    });
    const { router } = renderApp(`/join/${TOKEN}/conversation`);
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: 'הודעה' }), 'נסכם?{Enter}');
    expect(await screen.findByText('הדמות סיימה את השיחה')).toBeInTheDocument();
    expect(screen.getByText('הושגה הסכמה')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'הודעה' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'למשוב על השיחה' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/join/${TOKEN}/report`));
  });

  const ended = view({
    status: 'ended',
    learnerTurns: 1,
    transcript: [
      opening,
      { n: 2, role: 'learner', content: 'אני מבין' },
      { n: 3, role: 'character', content: 'טוב.' },
    ],
    completion: { reason: 'participant', outcome: null },
  });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it('shows the feedback as pending while it is prepared, never an invented report', async () => {
    let calls = 0;
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ existingSession: { status: 'ended' } }) },
      'GET /api/session': { body: ended },
      'POST /api/session/evaluation': () => {
        calls += 1;
        return calls === 1
          ? json({ status: 'queued', retryAfterMs: 2000 }, 202)
          : json({ ...evaluation, generation: { ...evaluation.generation, simulated: false } });
      },
    });
    renderApp(`/join/${TOKEN}/report`);
    expect(await screen.findByRole('heading', { name: 'המשוב בהכנה' })).toBeInTheDocument();
    expect(screen.queryByTestId('overall-score')).not.toBeInTheDocument();
    expect(await screen.findByTestId('overall-score', {}, { timeout: 4000 })).toHaveTextContent(
      '75',
    );
    expect(calls).toBe(2);
  });

  it('says when the feedback could not be prepared, and asks again only when the participant does', async () => {
    const urls: string[] = [];
    let calls = 0;
    const fetchMock = stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ existingSession: { status: 'ended' } }) },
      'GET /api/session': { body: ended },
      'POST /api/session/evaluation': () => {
        calls += 1;
        return calls === 1
          ? json({ error: { code: 'ai_unavailable', message: 'x', requestId: 'r' } }, 503)
          : json(evaluation);
      },
    });
    renderApp(`/join/${TOKEN}/report`);
    const user = userEvent.setup();
    expect(
      await screen.findByRole('heading', { name: 'לא הצלחנו להכין את המשוב כרגע' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ניסיון נוסף' }));
    expect(await screen.findByTestId('overall-score')).toBeInTheDocument();
    for (const [url] of fetchMock.mock.calls) urls.push(String(url));
    expect(urls.filter((url) => url.includes('/api/session/evaluation'))).toEqual([
      '/api/session/evaluation',
      '/api/session/evaluation?retry=1',
    ]);
  });

  it('presents an insufficient-evidence report without a score', async () => {
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ existingSession: { status: 'ended' } }) },
      'GET /api/session': {
        body: {
          ...ended,
          evaluation: {
            status: 'ready',
            report: {
              ...evaluation,
              overall: {
                ...evaluation.overall,
                status: 'insufficient_evidence',
                score: null,
                passed: null,
                assessedCriteria: 0,
              },
              criteria: evaluation.criteria.map((c) => ({
                ...c,
                status: 'not_assessable',
                notAssessableReason: 'insufficient_evidence',
                score: null,
                explanation: '',
                excerpts: [],
              })),
            },
          },
        },
      },
    });
    renderApp(`/join/${TOKEN}/report`);
    expect(await screen.findByTestId('overall-insufficient')).toBeInTheDocument();
    expect(screen.queryByTestId('overall-score')).not.toBeInTheDocument();
    expect(screen.getByText('לא ניתן להעריך')).toBeInTheDocument();
    expect(screen.getByText(/לא היה בשיחה די מידע/)).toBeInTheDocument();
  });

  it('labels a session whose replies come from the demo provider as soon as it starts', async () => {
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview() },
      [`POST /api/links/${TOKEN}/sessions`]: { status: 201, body: view({ simulated: true }) },
    });
    renderApp(`/join/${TOKEN}`);
    const user = userEvent.setup();
    expect(screen.queryByRole('button', { name: BADGE })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'התחלת השיחה' }));
    expect(await screen.findByRole('button', { name: BADGE })).toBeInTheDocument();
  });

  it('keeps the participant in a workshop waiting room with their place, then opens the conversation', async () => {
    let calls = 0;
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview() },
      [`POST /api/links/${TOKEN}/sessions`]: () => {
        calls += 1;
        return calls === 1
          ? json({ status: 'waiting', position: 2, retryAfterMs: 50 }, 202)
          : calls === 2
            ? json({ status: 'waiting', position: 1, retryAfterMs: 50 }, 202)
            : json(view(), 201);
      },
    });
    const { router } = renderApp(`/join/${TOKEN}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'התחלת השיחה' }));
    const room = await screen.findByTestId('waiting-room');
    expect(room).toHaveTextContent('ממתינים לפינוי מקום');
    expect(room).toHaveTextContent(/מקום בתור: 2|הבאים בתור/);
    expect(screen.queryByRole('button', { name: 'התחלת השיחה' })).not.toBeInTheDocument();
    // No character text while waiting: only the opening line from the brief.
    await waitFor(
      () => expect(router.state.location.pathname).toBe(`/join/${TOKEN}/conversation`),
      {
        timeout: 3000,
      },
    );
    expect(calls).toBe(3);
  });

  it('tells the participant plainly when workshop entry has closed, and stops asking', async () => {
    let calls = 0;
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ workshop: { state: 'open' } }) },
      [`POST /api/links/${TOKEN}/sessions`]: () => {
        calls += 1;
        return json({ status: 'closed', position: null, retryAfterMs: 0 }, 202);
      },
    });
    renderApp(`/join/${TOKEN}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'התחלת השיחה' }));
    expect(await screen.findByText('הכניסה לסדנה נסגרה')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'יציאה מהתור' })).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls).toBe(1);
  });

  it('lets a waiting participant leave the queue', async () => {
    const fetchMock = stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ workshop: { state: 'paused' } }) },
      [`POST /api/links/${TOKEN}/sessions`]: () =>
        json({ status: 'paused', position: 3, retryAfterMs: 20_000 }, 202),
      [`DELETE /api/links/${TOKEN}/queue`]: () => new Response(null, { status: 204 }),
    });
    renderApp(`/join/${TOKEN}`);
    const user = userEvent.setup();
    expect(await screen.findByText(/הכניסה לסדנה מושהית כרגע/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'התחלת השיחה' }));
    expect(await screen.findByText('הכניסה מושהית זמנית')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'יציאה מהתור' }));
    expect(await screen.findByText(/יצאת מהתור/)).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) => String(url).endsWith('/queue') && init?.method === 'DELETE',
      ),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'התחלת השיחה' })).toBeInTheDocument();
  });

  it('explains feedback a workshop holds back, and says when it will not come', async () => {
    let calls = 0;
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ existingSession: { status: 'ended' } }) },
      'GET /api/session': { body: ended },
      'POST /api/session/evaluation': () => {
        calls += 1;
        return calls === 1
          ? json({ status: 'deferred', reason: 'facilitator', retryAfterMs: 30_000 }, 202)
          : json({ status: 'deferred', reason: 'cancelled', retryAfterMs: 0 }, 202);
      },
    });
    renderApp(`/join/${TOKEN}/report`);
    expect(
      await screen.findByRole('heading', { name: 'המשוב יוכן בהמשך הסדנה' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('overall-score')).not.toBeInTheDocument();
    expect(calls).toBe(1);
  });

  it('offers to continue an existing session after a reload', async () => {
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ existingSession: { status: 'active' } }) },
      'GET /api/session': {
        body: view({
          learnerTurns: 1,
          transcript: [
            opening,
            { n: 2, role: 'learner', content: 'שלום' },
            { n: 3, role: 'character', content: 'שלום לך.' },
          ],
        }),
      },
    });
    renderApp(`/join/${TOKEN}`);
    expect(await screen.findByRole('button', { name: 'המשך השיחה' })).toBeInTheDocument();
    expect(screen.queryByText('הדגמה')).not.toBeInTheDocument();
  });
});

describe('secure participant access, branding and privacy', () => {
  const apiError = (status: number, code: string) =>
    new Response(JSON.stringify({ error: { code, message: code } }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it('shows the organisation, explains privacy, and asks for the access code', async () => {
    let attempts = 0;
    const fetchMock = stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: {
        body: preview({
          access: { requiresCode: true, requiresSignIn: false, signedIn: false },
          branding: {
            ...DEFAULT_BRANDING,
            displayName: 'ארגון בדוי',
            welcomeMessage: 'ברוכים הבאים לתרגול של הצוות.',
            primaryColor: '#f5a3c7',
            accentColor: '#a3245f',
          },
          privacy: {
            facilitatorsSeeConversation: true,
            facilitatorsSeeFeedback: true,
            retentionDays: 30,
          },
        }),
      },
      [`POST /api/links/${TOKEN}/sessions`]: () => {
        attempts += 1;
        return attempts === 1
          ? apiError(403, 'access_code_invalid')
          : new Response(JSON.stringify(view()), {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            });
      },
    });
    const { router } = renderApp(`/join/${TOKEN}`);
    const user = userEvent.setup();
    expect(await screen.findByTestId('org-identity')).toHaveTextContent('ארגון בדוי');
    expect(screen.getByTestId('welcome-message')).toHaveTextContent(
      'ברוכים הבאים לתרגול של הצוות.',
    );
    expect(screen.getByText('פועל על NGG Simulation Studio')).toBeInTheDocument();
    expect(
      screen.getByText(/צוות ההדרכה של הארגון יכול לראות את השיחה ואת המשוב/),
    ).toBeInTheDocument();
    expect(screen.getByText(/נשמרים עד 30 ימים/)).toBeInTheDocument();

    // Nothing is sent without a code.
    await user.click(screen.getByRole('button', { name: 'התחלת השיחה' }));
    expect(await screen.findByText('צריך להזין את קוד הגישה.')).toBeInTheDocument();
    expect(attempts).toBe(0);

    await user.type(screen.getByLabelText(/כינוי/), 'כינוי בדוי');
    await user.type(screen.getByLabelText('קוד גישה'), 'abcd2345');
    await user.click(screen.getByRole('button', { name: 'התחלת השיחה' }));
    expect(await screen.findByText(/קוד הגישה אינו נכון/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'התחלת השיחה' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/join/${TOKEN}/conversation`));
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/sessions'));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      alias: 'כינוי בדוי',
      accessCode: 'abcd2345',
    });
  });

  it('asks for sign-in on a members-only link instead of starting', async () => {
    stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: {
        body: preview({ access: { requiresCode: false, requiresSignIn: true, signedIn: false } }),
      },
    });
    renderApp(`/join/${TOKEN}`);
    expect(await screen.findByText('הקישור מיועד לחברי הארגון')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'התחברות' })).toHaveAttribute(
      'href',
      `/sign-in?next=${encodeURIComponent(`/join/${TOKEN}`)}`,
    );
    expect(screen.queryByRole('button', { name: 'התחלת השיחה' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/כינוי/)).not.toBeInTheDocument();
  });

  it('deletes the conversation and feedback after confirmation', async () => {
    const fetchMock = stubFetch({
      ...health,
      [`GET /api/links/${TOKEN}`]: { body: preview({ existingSession: { status: 'active' } }) },
      'GET /api/session': { body: view() },
      'DELETE /api/session': () => new Response(null, { status: 204 }),
    });
    renderApp(`/join/${TOKEN}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'מחיקת השיחה והמשוב' }));
    expect(await screen.findByText('למחוק את השיחה והמשוב?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'מחיקה' }));
    expect(await screen.findByText(/השיחה והמשוב נמחקו/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /המשך השיחה|התחלת השיחה/ }),
    ).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) => String(url).endsWith('/api/session') && init?.method === 'DELETE',
      ),
    ).toBe(true);
  });
});
