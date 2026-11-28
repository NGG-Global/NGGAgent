import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { SessionEvaluationDetail, SessionResult, SimulationResults } from '@ngg/shared';
import { stubFetch } from '../../test/fetch-stub';
import { evaluation, healthDemo } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const SIM = '11111111-1111-4111-8111-111111111111';
const SESSION = '22222222-2222-4222-8222-222222222222';
const health = { 'GET /api/health': { body: healthDemo } };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const row = (overrides: Partial<SessionResult> = {}): SessionResult => ({
  sessionId: SESSION,
  version: 1,
  linkLabel: 'סדנה בדויה',
  participant: 'משתתף א',
  status: 'ended',
  startedAt: '2026-11-28T09:00:00.000Z',
  endedAt: '2026-11-28T09:10:00.000Z',
  learnerTurns: 4,
  completion: { reason: 'participant', outcome: null },
  transcriptRemoved: false,
  evaluation: {
    status: 'ready',
    mode: 'scored',
    overallStatus: 'assessed',
    score: 75,
    passed: true,
    reviewRevision: 0,
    evaluatorVersion: 'evaluator-2026.11-2',
    simulated: false,
  },
  ...overrides,
});

const detail = (overrides: Partial<SessionEvaluationDetail> = {}): SessionEvaluationDetail => ({
  simulationId: SIM,
  simulationTitle: 'שיחת משוב',
  characterName: 'יואב כהן',
  session: row(),
  transcript: [
    { n: 1, role: 'character', content: 'היי, ראיתי שנקבעה לנו פגישה.' },
    { n: 2, role: 'learner', content: 'אני מבין שזו תקופה עמוסה' },
    { n: 3, role: 'character', content: 'כן, מאוד.' },
  ],
  flaggedMessages: [],
  report: { ...evaluation, generation: { ...evaluation.generation, simulated: false } },
  originalReport: null,
  reviews: [],
  rubric: {
    mode: 'scored',
    scale: '1-5',
    passingScore: 70,
    criteria: [
      {
        id: 'active-listening',
        label: 'הקשבה ואמפתיה',
        description: '',
        weight: 3,
        anchors: { low: '', mid: '', high: '' },
      },
    ],
  },
  canReview: true,
  ...overrides,
});

describe('participant results (creators)', () => {
  it('lists sessions with their result, insufficient evidence and review marks', async () => {
    const results: SimulationResults = {
      sessions: [
        row({ evaluation: { ...row().evaluation, reviewRevision: 2 } }),
        row({
          sessionId: '33333333-3333-4333-8333-333333333333',
          participant: null,
          evaluation: {
            ...row().evaluation,
            overallStatus: 'insufficient_evidence',
            score: null,
            passed: null,
          },
        }),
        row({
          sessionId: '44444444-4444-4444-8444-444444444444',
          status: 'active',
          evaluation: { ...row().evaluation, status: 'none', score: null, passed: null },
        }),
      ],
      truncated: false,
    };
    stubFetch({ ...health, [`GET /api/studio/simulations/${SIM}/results`]: { body: results } });
    renderApp(`/simulations/${SIM}/results`);
    const table = await screen.findByRole('table', { name: 'תוצאות המשתתפים' });
    expect(within(table).getByText('75')).toBeInTheDocument();
    expect(within(table).getByText('נבדק')).toBeInTheDocument();
    expect(within(table).getByText('אין די מידע')).toBeInTheDocument();
    expect(within(table).getByText('אין משוב')).toBeInTheDocument();
    expect(within(table).getByText('ללא שם')).toBeInTheDocument();
    expect(screen.getByText(/לא להערכת עובדים רשמית/)).toBeInTheDocument();
  });

  it('explains that results need server storage in demo mode', async () => {
    stubFetch({
      ...health,
      [`GET /api/studio/simulations/${SIM}/results`]: {
        status: 501,
        body: { error: { code: 'not_implemented', message: 'x', requestId: 'r' } },
      },
    });
    renderApp(`/simulations/${SIM}/results`);
    expect(await screen.findByText('התוצאות לא זמינות במצב הדגמה')).toBeInTheDocument();
  });
});

describe('human review of an evaluation', () => {
  it('sends only the changed criterion with a required reason, and shows the history', async () => {
    const reviewed = detail({
      session: row({ evaluation: { ...row().evaluation, reviewRevision: 1 } }),
      report: {
        ...evaluation,
        criteria: evaluation.criteria.map((c) => ({ ...c, score: 2, reviewed: true })),
        review: { revision: 1, reviewedAt: '2026-11-28T10:00:00.000Z' },
      },
      originalReport: evaluation,
      reviews: [
        {
          revision: 1,
          reviewer: 'רכזת הלמידה',
          reason: 'הציטוט לא מראה הקשבה מלאה.',
          changes: [{ criterionId: 'active-listening', field: 'score', from: 4, to: 2 }],
          createdAt: '2026-11-28T10:00:00.000Z',
        },
      ],
    });
    const fetchMock = stubFetch({
      ...health,
      [`GET /api/studio/sessions/${SESSION}/evaluation`]: { body: detail() },
      [`POST /api/studio/sessions/${SESSION}/evaluation/reviews`]: () => json(reviewed),
    });
    renderApp(`/results/${SESSION}`);
    const user = userEvent.setup();
    expect(await screen.findByText('ההערכה לא נבדקה עדיין.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'בדיקה ועדכון' }));
    const save = screen.getByRole('button', { name: 'שמירת הבדיקה' });
    expect(save).toBeDisabled();
    await user.selectOptions(screen.getByLabelText(/^ציון/), '2');
    expect(save).toBeDisabled(); // a reason is required
    await user.type(screen.getByLabelText('סיבת השינוי'), 'הציטוט לא מראה הקשבה מלאה.');
    await user.click(save);

    expect(await screen.findByText('רכזת הלמידה', { exact: false })).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/reviews'));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      baseRevision: 0,
      reason: 'הציטוט לא מראה הקשבה מלאה.',
      criteria: [
        {
          criterionId: 'active-listening',
          status: 'assessed',
          score: 2,
          explanation: evaluation.criteria[0]?.explanation,
        },
      ],
    });
    expect(screen.getByText('עודכן בבדיקה מקצועית')).toBeInTheDocument();
  });

  it('reloads and says so when someone else reviewed it first', async () => {
    let loads = 0;
    stubFetch({
      ...health,
      [`GET /api/studio/sessions/${SESSION}/evaluation`]: () => {
        loads += 1;
        return json(detail());
      },
      [`POST /api/studio/sessions/${SESSION}/evaluation/reviews`]: () =>
        json({ error: { code: 'conflict', message: 'x', requestId: 'r' } }, 409),
    });
    renderApp(`/results/${SESSION}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'בדיקה ועדכון' }));
    await user.selectOptions(screen.getByLabelText('הערכה'), 'not_assessable');
    await user.type(screen.getByLabelText('סיבת השינוי'), 'אין די מידע.');
    await user.click(screen.getByRole('button', { name: 'שמירת הבדיקה' }));
    expect(await screen.findByText(/מישהו אחר עדכן את ההערכה/)).toBeInTheDocument();
    await waitFor(() => expect(loads).toBe(2));
  });

  it('prepares the feedback for a finished session, waiting while it is queued', async () => {
    let calls = 0;
    let loads = 0;
    stubFetch({
      ...health,
      [`GET /api/studio/sessions/${SESSION}/evaluation`]: () => {
        loads += 1;
        return json(loads === 1 ? detail({ report: null }) : detail());
      },
      [`POST /api/studio/sessions/${SESSION}/evaluation`]: () => {
        calls += 1;
        return calls === 1 ? json({ status: 'queued', retryAfterMs: 2000 }, 202) : json(evaluation);
      },
    });
    renderApp(`/results/${SESSION}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'הכנת משוב' }));
    expect(await screen.findByText('המשוב בהכנה')).toBeInTheDocument();
    expect(await screen.findByTestId('overall-score', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('warns when the participant wrote instructions aimed at the system', async () => {
    stubFetch({
      ...health,
      [`GET /api/studio/sessions/${SESSION}/evaluation`]: {
        body: detail({ flaggedMessages: [2] }),
      },
    });
    renderApp(`/results/${SESSION}`);
    expect(await screen.findByText(/נראה כמו הוראות למערכת/)).toBeInTheDocument();
  });
});
