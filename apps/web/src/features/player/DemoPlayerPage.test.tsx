import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { stubFetch } from '../../test/fetch-stub';
import { evaluation, healthDemo, publicSimulation, summary, turn } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const base = '/api/demo/simulations/feedback-missed-deadlines';

describe('demo player', () => {
  it('runs a conversation turn and shows the simulated evaluation', async () => {
    const fetchMock = stubFetch({
      'GET /api/health': { body: healthDemo },
      'GET /api/demo/simulations': { body: { simulations: [summary] } },
      [`GET ${base}`]: { body: publicSimulation },
      [`POST ${base}/turns`]: { body: turn },
      [`POST ${base}/evaluation`]: { body: evaluation },
    });
    const user = userEvent.setup();
    renderApp('/simulations/feedback-missed-deadlines/play');

    expect(
      await screen.findByRole('heading', { level: 1, name: publicSimulation.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(publicSimulation.character.openingLine)).toBeInTheDocument();
    expect(screen.getByText('תגובות מדומות')).toBeInTheDocument();

    const evaluate = screen.getByRole('button', { name: 'סיום וקבלת הערכה' });
    expect(evaluate).toBeDisabled();

    await user.type(screen.getByRole('textbox', { name: 'הודעה' }), 'אני מבין שזו תקופה עמוסה');
    await user.click(screen.getByRole('button', { name: 'שליחה' }));

    expect(await screen.findByText(turn.reply)).toBeInTheDocument();
    expect(screen.getByText('תורות שנותרו: 1')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'הודעה' })).toHaveValue('');

    const turnRequest = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/turns'));
    expect(JSON.parse(String(turnRequest?.[1]?.body))).toEqual({
      history: [{ role: 'character', content: publicSimulation.character.openingLine }],
      message: 'אני מבין שזו תקופה עמוסה',
    });

    await user.click(screen.getByRole('button', { name: 'סיום וקבלת הערכה' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'הערכת השיחה' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('overall-score')).toHaveTextContent('75');
    expect(screen.getByText(/הערכה מדומה/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'התחלה מחדש' }));
    await waitFor(() => expect(screen.queryByText(turn.reply)).not.toBeInTheDocument());
  });

  it('sends with Enter and shows a localised error when the API fails', async () => {
    stubFetch({
      'GET /api/health': { body: healthDemo },
      [`GET ${base}`]: { body: publicSimulation },
      [`POST ${base}/turns`]: {
        status: 503,
        body: { error: { code: 'ai_unavailable', message: 'unavailable', requestId: 'req-9' } },
      },
    });
    const user = userEvent.setup();
    renderApp('/simulations/feedback-missed-deadlines/play');

    await user.type(await screen.findByRole('textbox', { name: 'הודעה' }), 'שלום{Enter}');
    expect(
      await screen.findByText('שירות הבינה המלאכותית אינו זמין כרגע. יש לנסות שוב בעוד מספר דקות.'),
    ).toBeInTheDocument();
    expect(screen.getByText('מזהה לפנייה לתמיכה: req-9')).toBeInTheDocument();
    // The draft is kept so the learner can retry.
    expect(screen.getByRole('textbox', { name: 'הודעה' })).toHaveValue('שלום');
  });

  it('shows a not-found error for an unknown simulation', async () => {
    stubFetch({
      'GET /api/health': { body: healthDemo },
      'GET /api/demo/simulations/unknown': {
        status: 404,
        body: { error: { code: 'not_found', message: 'nf' } },
      },
    });
    renderApp('/simulations/unknown/play');
    expect(await screen.findByText('הפריט המבוקש לא נמצא.')).toBeInTheDocument();
  });
});
