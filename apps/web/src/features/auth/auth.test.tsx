import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { HealthResponse, SessionResponse } from '@ngg/shared';
import { safeNextPath } from '../../lib/session-context';
import { healthDemo, studioRows } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const healthSupabase: HealthResponse = { ...healthDemo, auth: 'supabase', database: 'configured' };

const session: SessionResponse = {
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'creator@example.test',
    displayName: 'Noa Creator',
    isPlatformAdmin: false,
  },
  memberships: [
    {
      organizationId: '00000000-0000-4000-8000-0000000000aa',
      slug: 'client-a',
      name: 'Fictional Client A',
      role: 'creator',
    },
  ],
  expiresAt: '2026-11-26T12:00:00.000Z',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const apiError = (code: string, status: number) => json({ error: { code, message: code } }, status);

/** A small stateful API: signed out until sign-in succeeds. */
function stubAuthApi(options: { signInResult?: Response; sessionWhenSignedOut?: Response } = {}) {
  let signedIn = false;
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost');
    const key = `${init?.method ?? 'GET'} ${url.pathname}`;
    calls.push(key);
    switch (key) {
      case 'GET /api/health':
        return json(healthSupabase);
      case 'GET /api/auth/session':
        return signedIn
          ? json(session)
          : (options.sessionWhenSignedOut ?? apiError('unauthenticated', 401));
      case 'POST /api/auth/sign-in': {
        const result = options.signInResult ?? json(session);
        if (result.ok) signedIn = true;
        return result;
      }
      case 'POST /api/auth/sign-out':
        signedIn = false;
        return json(null);
      case 'GET /api/demo/studio/simulations':
        return json({ simulations: studioRows });
      default:
        throw new Error(`Unexpected request in test: ${key}`);
    }
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

describe('creator sign-in (Supabase mode)', () => {
  it('sends a signed-out visitor to sign-in, then back to the page they asked for', async () => {
    const { fetchMock } = stubAuthApi();
    const { router } = renderApp('/simulations');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'כניסה למערכת NGG Simulation Studio' }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toBe('?next=%2Fsimulations');

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('דואר אלקטרוני'), 'creator@example.test');
    await user.type(screen.getByLabelText('סיסמה'), 'correct horse');
    await user.click(screen.getByRole('button', { name: 'כניסה' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'הסימולציות שלי' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/simulations');
    // The password goes only to our own API, as JSON.
    const signIn = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(String(signIn?.[0])).toBe('/api/auth/sign-in');
    expect(JSON.parse(String(signIn?.[1]?.body))).toEqual({
      email: 'creator@example.test',
      password: 'correct horse',
    });
  });

  it('shows the error for wrong credentials and clears the password', async () => {
    stubAuthApi({ signInResult: apiError('invalid_credentials', 401) });
    renderApp('/sign-in');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('דואר אלקטרוני'), 'creator@example.test');
    await user.type(screen.getByLabelText('סיסמה'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'כניסה' }));
    expect(await screen.findByText('הדואר האלקטרוני או הסיסמה אינם נכונים.')).toBeInTheDocument();
    expect(screen.getByLabelText('סיסמה')).toHaveValue('');
  });

  it('marks empty fields instead of calling the API', async () => {
    const { calls } = stubAuthApi();
    renderApp('/sign-in');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'כניסה' }));
    expect(screen.getAllByText('שדה חובה')).toHaveLength(2);
    expect(calls).not.toContain('POST /api/auth/sign-in');
  });

  it('tells a verified user without application access that access must be granted', async () => {
    stubAuthApi({ sessionWhenSignedOut: apiError('no_app_access', 403) });
    renderApp('/');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'אין גישה למערכת' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'ניווט ראשי' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'כניסה עם חשבון אחר' })).toBeInTheDocument();
  });

  it('gates the full-screen editor as well', async () => {
    stubAuthApi();
    renderApp('/simulations/new');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'כניסה למערכת NGG Simulation Studio' }),
    ).toBeInTheDocument();
  });

  it('shows the signed-in creator with their organisations and signs out', async () => {
    const { calls } = stubAuthApi();
    const { router } = renderApp('/sign-in');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('דואר אלקטרוני'), 'creator@example.test');
    await user.type(screen.getByLabelText('סיסמה'), 'correct horse');
    await user.click(screen.getByRole('button', { name: 'כניסה' }));

    await user.click(await screen.findByRole('button', { name: 'תפריט החשבון של Noa Creator' }));
    expect(await screen.findByText('Fictional Client A')).toBeInTheDocument();
    expect(screen.getByText('הרשאת עריכה')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'יציאה' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(calls).toContain('POST /api/auth/sign-out');
  });
});

describe('demo mode', () => {
  it('has no sign-in page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), 'http://localhost').pathname;
        if (path === '/api/health') return json(healthDemo);
        if (path === '/api/demo/studio/simulations') return json({ simulations: studioRows });
        throw new Error(`Unexpected request in test: ${path}`);
      }),
    );
    const { router } = renderApp('/sign-in');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'סקירה כללית' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });
});

describe('safeNextPath', () => {
  it.each([
    [null, '/'],
    ['/simulations', '/simulations'],
    ['//evil.example', '/'],
    ['https://evil.example', '/'],
    ['/sign-in?next=/x', '/'],
  ])('%s -> %s', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});
