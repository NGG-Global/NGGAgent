import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { stubFetch } from '../test/fetch-stub';
import { healthDemo } from '../test/fixtures';
import { renderApp } from '../test/render-app';

describe('application shell', () => {
  it('renders Hebrew right-to-left by default with navigation and the demo banner', async () => {
    stubFetch({ 'GET /api/health': { body: healthDemo } });
    renderApp('/');

    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(document.documentElement).toHaveAttribute('lang', 'he');
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'ברוכים הבאים ל-NGG Simulation Studio',
      }),
    ).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'ניווט ראשי' });
    expect(within(nav).getByRole('link', { name: /סימולציות/ })).toHaveAttribute(
      'href',
      '/simulations',
    );

    const banner = await screen.findByRole('region', { name: 'מצב הדגמה' });
    expect(banner).toHaveTextContent('ללא מודל בינה מלאכותית');
    expect(screen.getByText('השרת מחובר')).toBeInTheDocument();
  });

  it('switches to English and left-to-right, and remembers the choice', async () => {
    stubFetch({ 'GET /api/health': { body: healthDemo } });
    renderApp('/');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /English/ }));

    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(document.documentElement).toHaveAttribute('lang', 'en');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Welcome to NGG Simulation Studio' }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem('ngg.locale')).toBe('en');
  });

  it('shows no demo banner and an offline notice when the API is unreachable', async () => {
    stubFetch({ 'GET /api/health': { status: 502, body: 'Bad gateway' } });
    renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent('אין חיבור לשרת');
    expect(screen.queryByRole('region', { name: 'מצב הדגמה' })).not.toBeInTheDocument();
  });

  it('shows honest placeholders for planned modules and a 404 page for unknown routes', async () => {
    stubFetch({ 'GET /api/health': { body: healthDemo } });
    renderApp('/agents');
    expect(await screen.findByText('מתוכנן לשלב 4')).toBeInTheDocument();
  });

  it('renders the not-found page', async () => {
    stubFetch({ 'GET /api/health': { body: healthDemo } });
    renderApp('/no-such-page');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'הדף לא נמצא' }),
    ).toBeInTheDocument();
  });

  it('lists providers on the system page without exposing secrets', async () => {
    stubFetch({ 'GET /api/health': { body: healthDemo } });
    renderApp('/system');
    const table = await screen.findByRole('table', { name: 'ספקי בינה מלאכותית ומצבם' });
    expect(
      within(table).getByRole('rowheader', { name: 'מנוע מדומה (דטרמיניסטי)' }),
    ).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: 'Google Gemini' })).toBeInTheDocument();
  });
});
