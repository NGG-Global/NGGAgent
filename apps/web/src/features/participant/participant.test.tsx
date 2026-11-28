import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { stubFetch } from '../../test/fetch-stub';
import { evaluation, healthDemo, publicSimulation, turn } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const base = '/api/demo/simulations/feedback-missed-deadlines';
const routes = {
  'GET /api/health': { body: healthDemo },
  [`GET ${base}`]: { body: publicSimulation },
  [`POST ${base}/turns`]: { body: turn },
  [`POST ${base}/evaluation`]: { body: evaluation },
};

describe('participant workspace', () => {
  it('shows the introduction and character profile without any creator navigation', async () => {
    stubFetch(routes);
    renderApp('/p/feedback-missed-deadlines');
    expect(
      await screen.findByRole('heading', { level: 1, name: publicSimulation.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(publicSimulation.character.openingLine)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'ניווט ראשי' })).not.toBeInTheDocument();
    expect(screen.queryByText('הסימולציות שלי')).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'שלבי הסימולציה' })).toBeInTheDocument();
  });

  it('runs the conversation, confirms the end and shows a report whose citations highlight turns', async () => {
    const fetchMock = stubFetch(routes);
    const { router } = renderApp('/p/feedback-missed-deadlines');
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'התחלת השיחה' }));
    const end = await screen.findByRole('button', { name: 'סיום השיחה' });
    expect(end).toBeDisabled();

    await user.type(
      screen.getByRole('textbox', { name: 'הודעה' }),
      'אני מבין שזו תקופה עמוסה{Enter}',
    );
    expect(await screen.findByText(turn.reply)).toBeInTheDocument();
    // Internal signals (stance, provider) are creator-only.
    expect(screen.queryByText(/עמדת הדמות/)).not.toBeInTheDocument();

    const request = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/turns'));
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      history: [{ role: 'character', content: publicSimulation.character.openingLine }],
      message: 'אני מבין שזו תקופה עמוסה',
    });

    await user.click(screen.getByRole('button', { name: 'סיום השיחה' }));
    const dialog = await screen.findByRole('dialog', { name: 'לסיים את השיחה?' });
    await user.click(within(dialog).getByRole('button', { name: 'סיום וקבלת משוב' }));

    expect(await screen.findByTestId('overall-score')).toHaveTextContent('75');
    expect(router.state.location.pathname).toBe('/p/feedback-missed-deadlines/report');
    expect(screen.getByText(/משוב מדומה/)).toBeInTheDocument();

    // The criterion's quotation and the alternative phrasing both cite turn 2.
    const [citation] = screen.getAllByRole('button', { name: 'הצגת תור 2 בתמליל' });
    if (!citation) throw new Error('no citation');
    expect(screen.getByText(/4\u2069? מתוך \u2066?5/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ניסוחים חלופיים' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'צעדים לתרגול הבא' })).toBeInTheDocument();
    expect(screen.getByText(/אינו הערכת עובדים רשמית/)).toBeInTheDocument();
    await user.click(citation);
    expect(citation).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('utterance-2')).toHaveAttribute('aria-current', 'true');
    // The cited turn also appears in place under its criterion, so narrow screens need not jump.
    expect(screen.getByRole('figure', { name: 'תור 2' })).toHaveTextContent(
      'אני מבין שזו תקופה עמוסה',
    );
  });

  it('keeps the conversation after a reload within the same tab', async () => {
    stubFetch(routes);
    const first = renderApp('/p/feedback-missed-deadlines/conversation');
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: 'הודעה' }), 'שלום{Enter}');
    expect(await screen.findByText(turn.reply)).toBeInTheDocument();
    first.unmount();

    renderApp('/p/feedback-missed-deadlines');
    expect(await screen.findByRole('button', { name: 'המשך השיחה' })).toBeInTheDocument();
  });

  it('shows a friendly error for an unknown simulation', async () => {
    stubFetch({
      'GET /api/health': { body: healthDemo },
      'GET /api/demo/simulations/unknown': {
        status: 404,
        body: { error: { code: 'not_found', message: 'nf' } },
      },
    });
    renderApp('/p/unknown');
    expect(await screen.findByText('הפריט המבוקש לא נמצא.')).toBeInTheDocument();
  });

  it('redirects Phase 1 participant links', async () => {
    stubFetch(routes);
    const { router } = renderApp('/simulations/feedback-missed-deadlines/play');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/p/feedback-missed-deadlines'),
    );
  });
});
