import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AiAdminStatus } from '@ngg/shared';
import { stubFetch } from '../test/fetch-stub';
import { healthDemo, studioRows } from '../test/fixtures';
import { renderApp } from '../test/render-app';

const baseRoutes = {
  'GET /api/health': { body: healthDemo },
  'GET /api/demo/studio/simulations': { body: { simulations: studioRows } },
};

describe('creator workspace shell', () => {
  it('renders Hebrew RTL with the plum navigation, the demo bar and the overview register', async () => {
    stubFetch(baseRoutes);
    renderApp('/');
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'סקירה כללית' }),
    ).toBeInTheDocument();
    const [nav] = screen.getAllByRole('navigation', { name: 'ניווט ראשי' });
    if (!nav) throw new Error('navigation missing');
    expect(within(nav).getByRole('link', { name: 'הסימולציות שלי' })).toHaveAttribute(
      'href',
      '/simulations',
    );
    expect(await screen.findByRole('region', { name: 'מצב הדגמה' })).toBeInTheDocument();
    const register = await screen.findByRole('table', { name: 'סימולציות אחרונות' });
    expect(
      within(register).getByRole('link', { name: 'שיחת משוב: עמידה בלוחות זמנים' }),
    ).toHaveAttribute('href', '/simulations/feedback-missed-deadlines/edit');
  });

  it('switches to English LTR via a control whose name includes its visible label', async () => {
    stubFetch(baseRoutes);
    renderApp('/');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /English/ }));
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
  });

  it('shows an offline notice and no demo bar when the API is unreachable', async () => {
    stubFetch({
      'GET /api/health': { status: 502, body: 'Bad gateway' },
      'GET /api/demo/studio/simulations': { status: 502, body: '' },
    });
    renderApp('/');
    expect(
      (await screen.findAllByRole('alert')).some((el) =>
        el.textContent?.includes('אין חיבור לשרת'),
      ),
    ).toBe(true);
    expect(screen.queryByRole('region', { name: 'מצב הדגמה' })).not.toBeInTheDocument();
  });
});

describe('my simulations register', () => {
  it('filters by status with counts and explains an empty result', async () => {
    stubFetch(baseRoutes);
    renderApp('/simulations');
    const user = userEvent.setup();
    const table = await screen.findByRole('table', { name: 'רשימת הסימולציות' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);

    await user.click(screen.getByRole('radio', { name: /טיוטות/ }));
    expect(
      within(screen.getByRole('table', { name: 'רשימת הסימולציות' })).getAllByRole('row'),
    ).toHaveLength(2);

    await user.click(screen.getByRole('radio', { name: /בארכיון/ }));
    expect(screen.getByText('לא נמצאו סימולציות')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ניקוי הסינון' }));
    expect(
      within(screen.getByRole('table', { name: 'רשימת הסימולציות' })).getAllByRole('row'),
    ).toHaveLength(3);
  });

  it('searches by reference code', async () => {
    stubFetch(baseRoutes);
    renderApp('/simulations');
    const user = userEvent.setup();
    await screen.findByRole('table', { name: 'רשימת הסימולציות' });
    await user.type(
      screen.getByRole('searchbox', { name: 'חיפוש לפי שם, מזהה או לקוח' }),
      'SIM-003',
    );
    const rows = within(screen.getByRole('table', { name: 'רשימת הסימולציות' })).getAllByRole(
      'row',
    );
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent('ניהול קונפליקט');
  });
});

describe('knowledge bases', () => {
  it('labels sample data and validates the create dialog, including file type', async () => {
    stubFetch(baseRoutes);
    renderApp('/knowledge');
    const user = userEvent.setup({ applyAccept: false });
    expect(await screen.findAllByText('נתוני דוגמה')).not.toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'מאגר ידע חדש' }));
    const dialog = await screen.findByRole('dialog', { name: 'מאגר ידע חדש' });
    await user.click(within(dialog).getByRole('button', { name: 'יצירת המאגר' }));
    expect(within(dialog).getByText('שדה חובה')).toBeInTheDocument();

    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, [
      new File(['x'], 'notes.pdf', { type: 'application/pdf' }),
      new File(['x'], 'photo.png', { type: 'image/png' }),
    ]);
    expect(within(dialog).getByText('notes.pdf')).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('photo.png');

    await user.type(within(dialog).getByRole('textbox', { name: 'שם המאגר' }), 'מאגר בדיקה');
    await user.click(within(dialog).getByRole('button', { name: 'יצירת המאגר' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('מאגר בדיקה')).toBeInTheDocument();
  });
});

describe('workshops', () => {
  it('warns when a workshop exceeds free-tier concurrency', async () => {
    stubFetch(baseRoutes);
    renderApp('/workshops');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'סדנה חדשה' }));
    const dialog = await screen.findByRole('dialog', { name: 'סדנה חדשה' });
    const participants = within(dialog).getByRole('spinbutton', { name: 'מספר משתתפים' });
    await user.clear(participants);
    await user.type(participants, '12');
    expect(within(dialog).getByText(/עלולים לחרוג ממכסות/)).toBeInTheDocument();
  });
});

describe('AI providers', () => {
  const adminStatus: AiAdminStatus = {
    live: true,
    problem: null,
    killSwitch: { environment: false, runtime: false, effective: false },
    coordinator: true,
    providers: [
      {
        id: 'groq',
        kind: 'cloud-free-tier',
        privacy: 'no-training',
        approvedDataClasses: ['fictional'],
        configured: true,
        enabled: true,
        capabilities: {
          multiTurn: true,
          systemInstructions: true,
          streaming: true,
          jsonOutput: 'object',
          usageReporting: true,
          rateLimitHeaders: true,
        },
        limits: {},
        used: { minuteRequests: 1, minuteTokens: 900, dayRequests: 12, dayTokens: 9000 },
        cooldownUntil: null,
        models: [
          {
            key: 'groq:openai/gpt-oss-120b',
            model: 'openai/gpt-oss-120b',
            label: 'GPT-OSS 120B (Groq)',
            purposes: ['roleplay'],
            hebrew: 'adequate',
            tier: 'standard',
            contextTokens: 131072,
            maxOutputTokens: 1024,
            json: true,
            license: 'Apache-2.0',
            verifiedAt: '2026-11-27',
            limits: { rpm: 20, rpd: 700 },
            observed: {
              used: { minuteRequests: 1, minuteTokens: 900, dayRequests: 12, dayTokens: 9000 },
              estimatedRemaining: { minuteRequests: 19, dayRequests: 688 },
              inFlight: 0,
              cooldownUntil: null,
              circuit: 'closed',
              latencyEwmaMs: 640,
              lastHour: { ok: 12, failed: 0, failureRate: 0 },
              lastFailure: null,
              lastSuccessAt: 1_800_000_000_000,
            },
          },
        ],
      },
    ],
    global: { inFlight: 0, concurrency: 12, dayRequests: 12, requestsPerDay: 1500 },
    budgets: [],
    queue: { dialogue: 0, recovery: 0, evaluation: 0, admin: 0 },
    generatedAt: '2026-11-27T10:00:00.000Z',
  };

  it('shows administrators the gateway state, configuration names and estimated usage', async () => {
    stubFetch({
      ...baseRoutes,
      'GET /api/admin/ai/status': { body: adminStatus },
      'POST /api/admin/ai/providers/groq/test': {
        body: {
          ok: true,
          provider: 'groq',
          model: 'openai/gpt-oss-120b',
          latencyMs: 512,
          failure: null,
          simulated: false,
        },
      },
    });
    renderApp('/providers');
    expect(await screen.findByText('פעיל עם ספקים אמיתיים')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'ספקים' });
    expect(within(table).getByText('GROQ_API_KEY')).toBeInTheDocument();
    expect(within(table).getByText('ללא אימון על הנתונים')).toBeInTheDocument();
    const models = screen.getByRole('table', { name: 'מודלים מאושרים' });
    expect(within(models).getByText('נותרו בהערכה: 19 לדקה · 688 להיום')).toBeInTheDocument();
    expect(screen.getByText(/ספירה של NGG מול המכסות/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(within(table).getByRole('button', { name: 'בדיקת חיבור' }));
    expect(await within(table).findByText('החיבור תקין (512 אלפיות שנייה)')).toBeInTheDocument();
  });

  it('asks before pausing all AI', async () => {
    stubFetch({
      ...baseRoutes,
      'GET /api/admin/ai/status': { body: adminStatus },
      'POST /api/admin/ai/kill-switch': {
        body: {
          ...adminStatus,
          killSwitch: { environment: false, runtime: true, effective: true },
        },
      },
    });
    renderApp('/providers');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'השהיית כל הבינה המלאכותית' }));
    const dialog = await screen.findByRole('dialog', { name: 'להשהות את הבינה המלאכותית?' });
    await user.click(within(dialog).getByRole('button', { name: 'השהיית כל הבינה המלאכותית' }));
    expect(await screen.findByText('מושהה על ידי מנהל')).toBeInTheDocument();
  });

  it('shows creators who are not administrators only the provider list', async () => {
    stubFetch({
      ...baseRoutes,
      'GET /api/admin/ai/status': {
        status: 403,
        body: { error: { code: 'forbidden', message: 'Administrators only' } },
      },
    });
    renderApp('/providers');
    expect(await screen.findByText(/זמינים למנהלי המערכת בלבד/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'השהיית כל הבינה המלאכותית' }),
    ).not.toBeInTheDocument();
  });
});

describe('analytics', () => {
  it('offers a table view of every chart', async () => {
    stubFetch(baseRoutes);
    renderApp('/analytics');
    const user = userEvent.setup();
    const toggles = await screen.findAllByRole('button', { name: 'הצגה כטבלה' });
    expect(toggles.length).toBeGreaterThanOrEqual(2);
    const [first] = toggles;
    if (!first) throw new Error('toggle missing');
    await user.click(first);
    expect(screen.getByRole('button', { name: 'הסתרת הטבלה' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });
});

describe('not found', () => {
  it('renders inside the creator shell', async () => {
    stubFetch(baseRoutes);
    renderApp('/nope');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'הדף לא נמצא' }),
    ).toBeInTheDocument();
  });
});
