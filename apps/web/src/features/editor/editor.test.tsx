import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { exportDefinition } from '@ngg/shared';
import { stubFetch } from '../../test/fetch-stub';
import {
  completeDefinition,
  exampleDetail,
  healthDemo,
  studioRows,
  templates,
  turn,
} from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const STORAGE_KEY = 'ngg.studio.builder.v1';

const routes = {
  'GET /api/health': { body: healthDemo },
  'GET /api/demo/studio/simulations': { body: { simulations: studioRows } },
  'GET /api/demo/studio/simulations/feedback-missed-deadlines': { body: exampleDetail },
  'GET /api/demo/studio/templates': { body: { templates } },
  'GET /api/demo/studio/knowledge-bases': { body: { knowledgeBases: [] } },
  'POST /api/demo/studio/rehearsal/turns': { body: turn },
};

type Stored = Record<string, { row: { revision: number; status: string }; definition: unknown }>;
const stored = (): Stored => JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Stored;

/** Creates a draft from the template through the register's dialog; returns its id. */
async function createFromTemplate(user: ReturnType<typeof userEvent.setup>): Promise<string> {
  renderApp('/simulations');
  await user.click(await screen.findByRole('button', { name: 'סימולציה חדשה' }));
  const dialog = await screen.findByRole('dialog', { name: 'סימולציה חדשה' });
  await user.click(within(dialog).getByRole('radio', { name: /שיחת משוב לדוגמה/ }));
  await user.click(within(dialog).getByRole('button', { name: 'יצירה' }));
  await screen.findByRole('textbox', { name: 'שם הסימולציה' });
  const [id] = Object.keys(stored());
  if (!id) throw new Error('nothing was stored');
  return id;
}

describe('no-code builder (demo mode, drafts in this browser)', () => {
  beforeEach(() => window.localStorage.clear());

  it('creates from a template, then autosaves edits with a new revision', async () => {
    stubFetch(routes);
    const user = userEvent.setup();
    const id = await createFromTemplate(user);
    expect(screen.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue('שיחת משוב לדוגמה');
    expect(screen.getByText('SIM-004')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'שם הסימולציה' }), ' ב');
    expect(screen.getAllByText('יש שינויים שטרם נשמרו').length).toBeGreaterThan(0);
    await waitFor(
      () => expect(screen.getAllByText('כל השינויים נשמרו').length).toBeGreaterThan(0),
      { timeout: 4000 },
    );
    const entry = stored()[id];
    expect(entry?.row.revision).toBe(2);
    expect((entry?.definition as { general: { name: string } }).general.name).toBe(
      'שיחת משוב לדוגמה ב',
    );
  });

  it('validates after blur and lists missing fields with a jump link in the preview', async () => {
    stubFetch(routes);
    const user = userEvent.setup();
    await createFromTemplate(user);
    await user.click(screen.getByRole('tab', { name: 'דמות' }));
    const name = screen.getByRole('textbox', { name: 'שם הדמות' });
    await user.clear(name);
    await user.tab();
    expect(screen.getByText('שדה חובה')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /תצוגה מקדימה/ }));
    expect(screen.getByText('שדות שדורשים השלמה: 1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'מעבר לשדה' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'שם הדמות' })).toHaveFocus());
  });

  it('keeps advanced character details behind progressive disclosure', async () => {
    stubFetch(routes);
    const user = userEvent.setup();
    await createFromTemplate(user);
    await user.click(screen.getByRole('tab', { name: 'דמות' }));
    expect(screen.queryByRole('textbox', { name: 'ניסיון' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'הצגת פרטים נוספים על הדמות' }));
    expect(screen.getByRole('textbox', { name: /ניסיון/ })).toBeInTheDocument();
    expect(screen.getAllByText('לא מוצג למשתתפים').length).toBeGreaterThanOrEqual(4);
  });

  it('adds a semantic behaviour rule from the common examples', async () => {
    stubFetch(routes);
    const user = userEvent.setup();
    await createFromTemplate(user);
    await user.click(screen.getByRole('tab', { name: 'התנהגות' }));
    await user.click(screen.getByRole('button', { name: 'המשתתף מגלה סקרנות אמיתית' }));
    expect(screen.getByRole('textbox', { name: 'מצב' })).toHaveValue('המשתתף מגלה סקרנות אמיתית');
    expect(screen.getByRole('textbox', { name: 'תגובת הדמות' })).toHaveValue(
      'הדמות חושפת את החששות הרלוונטיים',
    );
  });

  it('rehearses the unsaved draft with the mock provider', async () => {
    const fetchMock = stubFetch(routes);
    const user = userEvent.setup();
    await createFromTemplate(user);
    await user.click(screen.getByRole('tab', { name: /תצוגה מקדימה/ }));
    await user.type(screen.getByRole('textbox', { name: 'הודעה' }), 'מה שלומך?');
    await user.click(screen.getByRole('button', { name: 'שליחה' }));
    expect(await screen.findByText(turn.reply)).toBeInTheDocument();
    expect(screen.getByText(/עמדת הדמות/)).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/rehearsal/turns'));
    const body = JSON.parse(String(call?.[1]?.body)) as { definition: { general: unknown } };
    expect(body.definition.general).toBeDefined();
  });

  it('opens built-in examples read-only and edits a copy', async () => {
    stubFetch(routes);
    const user = userEvent.setup();
    renderApp('/simulations/feedback-missed-deadlines/edit');
    expect(await screen.findByText('זו דוגמה מובנית')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveAttribute('readonly');
    await user.click(screen.getByRole('button', { name: 'יצירת עותק לעריכה' }));
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue(
        'שיחת משוב לדוגמה (עותק)',
      ),
    );
    expect(screen.getByRole('textbox', { name: 'שם הסימולציה' })).not.toHaveAttribute('readonly');
  });

  it('archives (read-only) and restores from the editor', async () => {
    stubFetch(routes);
    const user = userEvent.setup();
    const id = await createFromTemplate(user);
    await user.click(screen.getByRole('button', { name: 'פעולות נוספות' }));
    await user.click(await screen.findByRole('menuitem', { name: 'העברה לארכיון' }));
    await user.click(await screen.findByRole('button', { name: 'העברה לארכיון' }));
    expect(await screen.findByText('הסימולציה בארכיון')).toBeInTheDocument();
    expect(stored()[id]?.row.status).toBe('archived');
    await user.click(screen.getByRole('button', { name: 'החזרה לטיוטות' }));
    await waitFor(() => expect(stored()[id]?.row.status).toBe('draft'));
  });

  it('detects a save from another tab and offers both versions', async () => {
    stubFetch(routes);
    const user = userEvent.setup();
    const id = await createFromTemplate(user);
    // Another tab saves first.
    const all = stored();
    const entry = all[id];
    if (!entry) throw new Error('missing');
    entry.row.revision = 5;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));

    await user.type(screen.getByRole('textbox', { name: 'שם הסימולציה' }), '!');
    expect(
      await screen.findByText('הטיוטה שונתה במקום אחר', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'שמירת הגרסה שלי' }));
    await waitFor(() => expect(stored()[id]?.row.revision).toBe(6));
  });

  it('imports a versioned JSON export and rejects other files', async () => {
    stubFetch(routes);
    const user = userEvent.setup();
    renderApp('/simulations?new=1');
    const dialog = await screen.findByRole('dialog', { name: 'סימולציה חדשה' });
    const input = dialog.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('no file input');

    await user.upload(input, new File(['{"hello":1}'], 'other.json', { type: 'application/json' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'הקובץ אינו ייצוא של סימולציה',
    );

    const definition = completeDefinition();
    definition.general.name = 'ייבוא לבדיקה';
    const file = new File([JSON.stringify(exportDefinition(definition))], 'sim.json', {
      type: 'application/json',
    });
    await user.upload(input, file);
    expect(await within(dialog).findByText('הקובץ תקין: sim.json')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'יצירה' }));
    expect(await screen.findByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue(
      'ייבוא לבדיקה',
    );
  });
});
