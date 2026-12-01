import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { HealthResponse, OrganizationBranding, SessionResponse } from '@ngg/shared';
import { healthDemo } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const ORG = '00000000-0000-4000-8000-0000000000a1';
const healthSupabase: HealthResponse = { ...healthDemo, auth: 'supabase', database: 'configured' };
const session = (role: 'org_admin' | 'creator'): SessionResponse => ({
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'admin@example.test',
    displayName: 'Fictional Admin',
    isPlatformAdmin: false,
  },
  memberships: [{ organizationId: ORG, slug: 'client-a', name: 'Fictional Client A', role }],
  expiresAt: '2026-11-28T12:00:00.000Z',
});
const branding = (overrides: Partial<OrganizationBranding> = {}): OrganizationBranding => ({
  organizationId: ORG,
  organizationName: 'Fictional Client A',
  displayName: null,
  primaryColor: null,
  welcomeMessage: null,
  completionMessage: null,
  hasLogo: false,
  logoUpdatedAt: null,
  transcriptRetentionDays: null,
  platformRetentionDays: 180,
  canEdit: true,
  ...overrides,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stubApi(role: 'org_admin' | 'creator', current: OrganizationBranding) {
  const calls: { key: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost');
      const key = `${init?.method ?? 'GET'} ${url.pathname}`;
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null;
      calls.push({ key, body });
      if (key === 'GET /api/health') return json(healthSupabase);
      if (key === 'GET /api/auth/session') return json(session(role));
      if (key === `GET /api/studio/organizations/${ORG}/branding`) return json(current);
      if (key === `PUT /api/studio/organizations/${ORG}/branding`) {
        return json({ ...current, ...(body as object) });
      }
      throw new Error(`Unexpected request in test: ${key}`);
    }),
  );
  return calls;
}

describe('organisation branding (settings)', () => {
  it('lets an administrator set the name, colour, messages and a shorter retention', async () => {
    const calls = stubApi('org_admin', branding());
    renderApp('/settings');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'מיתוג ופרטיות' }));
    await user.type(await screen.findByLabelText(/שם לתצוגה/), 'לקוח בדוי');
    // A light colour is darkened for buttons and links, and the page says so.
    await user.type(screen.getByLabelText(/צבע ראשי/), '#F5A3C7');
    expect(screen.getByTestId('branding-sample')).toHaveTextContent(/בהיר מדי/);
    await user.type(screen.getByLabelText(/הודעת פתיחה/), 'ברוכים הבאים.');
    await user.type(screen.getByLabelText(/שמירת שיחות/), '400');
    await user.click(screen.getByRole('button', { name: 'שמירה' }));
    expect(await screen.findByText('צריך להזין מספר ימים בין 7 ל-180.')).toBeInTheDocument();
    expect(calls.some((c) => c.key.startsWith('PUT'))).toBe(false);

    await user.clear(screen.getByLabelText(/שמירת שיחות/));
    await user.type(screen.getByLabelText(/שמירת שיחות/), '30');
    await user.click(screen.getByRole('button', { name: 'שמירה' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({
        displayName: 'לקוח בדוי',
        primaryColor: '#f5a3c7',
        welcomeMessage: 'ברוכים הבאים.',
        completionMessage: null,
        transcriptRetentionDays: 30,
      }),
    );
  });

  it('shows branding read-only to members who are not administrators', async () => {
    stubApi('creator', branding({ canEdit: false, displayName: 'לקוח בדוי' }));
    renderApp('/settings');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'מיתוג ופרטיות' }));
    expect(await screen.findByText(/רק מנהלי הארגון יכולים לערוך/)).toBeInTheDocument();
    expect(screen.getByLabelText(/שם לתצוגה/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'שמירה' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'העלאת לוגו' })).not.toBeInTheDocument();
  });
});
