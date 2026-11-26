import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations, navigateTo } from './helpers';

const CREATOR_PAGES = [
  { path: '/', heading: 'סקירה כללית' },
  { path: '/simulations', heading: 'הסימולציות שלי' },
  { path: '/knowledge', heading: 'מאגרי ידע' },
  { path: '/workshops', heading: 'סדנאות' },
  { path: '/analytics', heading: 'תוצאות ואנליטיקה' },
  { path: '/providers', heading: 'ספקי בינה מלאכותית' },
  { path: '/settings', heading: 'הגדרות' },
  { path: '/design-system', heading: 'מערכת העיצוב' },
] as const;

test.describe('creator workspace', () => {
  test('opens in Hebrew RTL with the demo bar and a live API', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'סקירה כללית' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'מצב הדגמה' })).toBeVisible();
    await expect(
      page.getByRole('table', { name: 'סימולציות אחרונות' }).getByRole('row'),
    ).not.toHaveCount(0);
  });

  test('navigates through every module', async ({ page }) => {
    await page.goto('/');
    for (const target of CREATOR_PAGES.slice(1, 7)) {
      await navigateTo(page, target.heading);
      await expect(page.getByRole('heading', { level: 1, name: target.heading })).toBeVisible();
    }
  });

  for (const target of CREATOR_PAGES) {
    test(`${target.path} has no serious accessibility violations and no sideways scroll`, async ({
      page,
    }) => {
      await page.goto(target.path);
      await expect(page.getByRole('heading', { level: 1, name: target.heading })).toBeVisible();
      await expect(page.getByRole('region', { name: 'מצב הדגמה' })).toBeVisible();
      await expectNoHorizontalScroll(page);
      await expectNoSeriousA11yViolations(page);
    });
  }

  test('filters the register and opens a simulation in the editor', async ({ page }) => {
    await page.goto('/simulations');
    const table = page.getByRole('table', { name: 'רשימת הסימולציות' });
    await expect(table.getByRole('row')).toHaveCount(4);
    await page.getByText('טיוטות', { exact: false }).first().click();
    await expect(table.getByRole('row')).toHaveCount(2);
    await page.getByText('הכול').click();
    await table.getByRole('link', { name: 'שיחת משוב: עמידה בלוחות זמנים' }).click();
    await expect(page.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue(
      'שיחת משוב: עמידה בלוחות זמנים',
    );
  });

  test('switches to English and back, keeping the choice after reload', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /English/ }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await page.getByRole('button', { name: /עברית/ }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

test.describe('simulation editor', () => {
  test('validates, saves to this browser and guards unsaved changes', async ({ page }) => {
    await page.goto('/simulations/feedback-missed-deadlines/edit');
    const title = page.getByRole('textbox', { name: 'שם הסימולציה' });
    await expect(title).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoSeriousA11yViolations(page);

    await page.getByRole('tab', { name: 'דמות' }).click();
    const name = page.getByRole('textbox', { name: 'שם הדמות' });
    await name.fill('');
    await name.blur();
    await expect(page.getByText('שדה חובה')).toBeVisible();

    await page.getByRole('link', { name: 'הסימולציות שלי' }).click();
    await expect(page.getByRole('dialog', { name: 'לצאת בלי לשמור?' })).toBeVisible();
    await page.getByRole('button', { name: 'ביטול' }).click();

    // A value different from the original, so there is a change to save.
    await name.fill('יואב כהן-לוי');
    await page.getByRole('button', { name: 'שמירת טיוטה' }).click();
    await expect(page.getByText('הטיוטה נשמרה', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'הסימולציות שלי' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'הסימולציות שלי' })).toBeVisible();
  });

  test('test console shows creator-only signals for a published simulation', async ({ page }) => {
    await page.goto('/simulations/feedback-missed-deadlines/edit?tab=test');
    await page
      .getByRole('textbox', { name: 'הודעה' })
      .fill('אני מבין שזו תקופה לא פשוטה. מה קורה?');
    await page.getByRole('button', { name: 'שליחה' }).click();
    await expect(page.getByText(/עמדת הדמות/)).toBeVisible();
    await expect(page.getByText('ngg-mock-deterministic-v1')).toBeVisible();
  });
});
