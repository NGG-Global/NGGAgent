import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { stubFetch } from '../../test/fetch-stub';
import { fullSimulation, healthDemo, studioRows } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const routes = {
  'GET /api/health': { body: healthDemo },
  'GET /api/demo/studio/simulations': { body: { simulations: studioRows } },
  'GET /api/demo/studio/simulations/feedback-missed-deadlines': { body: fullSimulation },
};

describe('simulation editor', () => {
  it('loads a simulation, tracks unsaved changes and saves to this browser', async () => {
    stubFetch(routes);
    renderApp('/simulations/feedback-missed-deadlines/edit');
    const user = userEvent.setup();
    const title = await screen.findByRole('textbox', { name: 'שם הסימולציה' });
    expect(title).toHaveValue(fullSimulation.title);
    expect(screen.getByText('כל השינויים נשמרו')).toBeInTheDocument();

    await user.type(title, ' (גרסה ב)');
    expect(screen.getByText('שינויים שלא נשמרו')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'שמירת טיוטה' }));

    expect(await screen.findByText('הטיוטה נשמרה')).toBeInTheDocument();
    const stored = JSON.parse(
      window.localStorage.getItem('ngg.studio.drafts.v1') ?? '{}',
    ) as Record<string, { draft: { title: string } }>;
    expect(stored['feedback-missed-deadlines']?.draft.title).toBe(
      `${fullSimulation.title} (גרסה ב)`,
    );
  });

  it('shows a field error after blur and lists it in the publish checklist with a jump link', async () => {
    stubFetch(routes);
    renderApp('/simulations/feedback-missed-deadlines/edit');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'דמות' }));
    const name = screen.getByRole('textbox', { name: 'שם הדמות' });
    await user.clear(name);
    await user.tab();
    expect(screen.getByText('שדה חובה')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /פרסום/ }));
    expect(screen.getByText('שדות שדורשים השלמה: 1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'מעבר לשדה' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'שם הדמות' })).toHaveFocus());
  });

  it('keeps hidden character fields marked as not shown to participants', async () => {
    stubFetch(routes);
    renderApp('/simulations/feedback-missed-deadlines/edit?tab=character');
    expect(await screen.findByRole('textbox', { name: 'מניע נסתר' })).toBeInTheDocument();
    expect(screen.getAllByText('לא מוצג למשתתפים').length).toBeGreaterThanOrEqual(4);
  });

  it('asks before leaving with unsaved changes', async () => {
    stubFetch(routes);
    renderApp('/simulations/feedback-missed-deadlines/edit');
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: 'שם הסימולציה' }), '!');
    await user.click(screen.getByRole('link', { name: 'הסימולציות שלי' }));
    const dialog = await screen.findByRole('dialog', { name: 'לצאת בלי לשמור?' });
    await user.click(within(dialog).getByRole('button', { name: 'ביטול' }));
    expect(screen.getByRole('textbox', { name: 'שם הסימולציה' })).toBeInTheDocument();
  });

  it('creates a new draft with the next reference and keeps editing after the first save', async () => {
    stubFetch(routes);
    const { router } = renderApp('/simulations/new');
    const user = userEvent.setup();
    await user.type(
      await screen.findByRole('textbox', { name: 'שם הסימולציה' }),
      'סימולציה חדשה לבדיקה',
    );
    expect(screen.getAllByText('SIM-004').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'שמירת טיוטה' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/simulations/draft-sim-004/edit'),
    );
    expect(screen.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue(
      'סימולציה חדשה לבדיקה',
    );
  });
});
