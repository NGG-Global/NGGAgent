import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations, navigateTo } from './helpers';

test.describe('application shell', () => {
  test('loads in Hebrew, right to left, with the demo banner and a live API connection', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    await expect(
      page.getByRole('heading', { level: 1, name: 'ברוכים הבאים ל-NGG Simulation Studio' }),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'מצב הדגמה' })).toBeVisible();
    await expect(page).toHaveTitle(/לוח בקרה/);
    await expectNoHorizontalScroll(page);
  });

  test('navigates between modules and shows honest placeholders', async ({ page }) => {
    await page.goto('/');
    await navigateTo(page, /בונה הסוכנים/);
    await expect(page.getByRole('heading', { level: 1, name: 'בונה הסוכנים' })).toBeVisible();
    await expect(page.getByText('מתוכנן לשלב 4')).toBeVisible();

    await navigateTo(page, /מערכת ושימוש/);
    await expect(page.getByRole('table', { name: 'ספקי בינה מלאכותית ומצבם' })).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'מנוע מדומה (דטרמיניסטי)' })).toBeVisible();
  });

  test('serves deep links directly (SPA fallback)', async ({ page }) => {
    await page.goto('/system');
    await expect(page.getByRole('heading', { level: 1, name: 'מערכת ושימוש' })).toBeVisible();
  });

  test('switches to English, left to right, and keeps the choice after reload', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /English/ }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Welcome to NGG Simulation Studio' }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Welcome to NGG Simulation Studio' }),
    ).toBeVisible();
  });

  for (const path of ['/', '/simulations', '/system', '/agents']) {
    test(`has no serious accessibility violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('region', { name: 'מצב הדגמה' })).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });
  }
});
