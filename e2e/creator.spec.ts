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

test.describe('no-code builder (demo mode: drafts in this browser, mock AI)', () => {
  test('creates from a template, autosaves, persists, validates and rehearses', async ({
    page,
  }) => {
    await page.goto('/simulations');
    await page.getByRole('button', { name: 'סימולציה חדשה' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'סימולציה חדשה' });
    await dialog.getByRole('radio', { name: /ניהול ציפיות לקידום/ }).check();
    await dialog.getByRole('button', { name: 'יצירה' }).click();

    const name = page.getByRole('textbox', { name: 'שם הסימולציה' });
    await expect(name).toHaveValue('ניהול ציפיות לקידום');
    await expectNoHorizontalScroll(page);
    await expectNoSeriousA11yViolations(page);

    // Autosave, then a reload reads the saved draft back.
    await name.fill('ניהול ציפיות לקידום, גרסה לבדיקה');
    await expect(page.getByText('כל השינויים נשמרו').first()).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue(
      'ניהול ציפיות לקידום, גרסה לבדיקה',
    );

    // Validation: a cleared required field is reported and listed in the preview.
    await page.getByRole('tab', { name: 'דמות' }).click();
    const character = page.getByRole('textbox', { name: 'שם הדמות' });
    await character.fill('');
    await character.blur();
    await expect(page.getByText('שדה חובה')).toBeVisible();
    await page.getByRole('tab', { name: /תצוגה מקדימה/ }).click();
    await expect(page.getByText('שדות שדורשים השלמה: 1')).toBeVisible();
    await page.getByRole('button', { name: 'מעבר לשדה' }).click();
    await expect(page.getByRole('textbox', { name: 'שם הדמות' })).toBeFocused();
    await page.getByRole('textbox', { name: 'שם הדמות' }).fill('אורי שגב');

    // The character's state and the ending conditions are on the behaviour tab.
    await page.getByRole('tab', { name: 'התנהגות' }).click();
    await expect(page.getByText('מצב הדמות', { exact: true })).toBeVisible();
    await expect(page.getByText('סיום השיחה', { exact: true })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoSeriousA11yViolations(page);

    // Rehearsal of the draft through the real Worker and the mock provider.
    await page.getByRole('tab', { name: /תצוגה מקדימה/ }).click();
    await expect(page.getByText('כל השדות הנדרשים מולאו.')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    const input = page.getByRole('textbox', { name: 'הודעה' });
    await input.fill('אני מבינה שזו אכזבה. איך אתה רואה את ההמשך שלך כאן?');
    await input.press('Enter');
    await expect(page.locator('#utterance-3')).toBeVisible();
    await expect(page.getByText(/עמדת הדמות/)).toBeVisible();
    await expect(page.getByText('ngg-mock-deterministic-v1')).toBeVisible();
    // Creators see the character's state after each rehearsal turn (participants never do).
    await expect(page.getByText(/מצב: אמון \d+/)).toBeVisible();
    await page.getByRole('button', { name: 'סיום והערכה' }).click();
    await expect(page.getByRole('heading', { name: 'משוב מדומה' })).toBeVisible();
    await expect(page.getByText('ציון כולל')).toBeVisible();
  });

  test('exports, imports, duplicates and archives', async ({ page }) => {
    await page.goto('/simulations/new');
    const dialog = page.getByRole('dialog', { name: 'סימולציה חדשה' });
    await dialog.getByRole('radio', { name: /פתרון קונפליקט בין צוותים/ }).check();
    await dialog.getByRole('button', { name: 'יצירה' }).click();
    await expect(page.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue(
      'פתרון קונפליקט בין צוותים',
    );

    // Export the definition as versioned JSON.
    await page.getByRole('button', { name: 'פעולות נוספות' }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'ייצוא כקובץ JSON' }).click();
    const download = await downloadPromise;
    const exported = JSON.parse(
      await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString()),
    ) as { format: string; schemaVersion: number; simulation: { general: { name: string } } };
    expect(exported.format).toBe('ngg-simulation-studio/simulation');
    expect(exported.schemaVersion).toBe(2);

    // Import it back as a new simulation.
    exported.simulation.general.name = 'קונפליקט מיובא';
    await page.goto('/simulations?new=1');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'conflict.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(exported)),
    });
    await expect(page.getByText('הקובץ תקין: conflict.json')).toBeVisible();
    await page.getByRole('button', { name: 'יצירה' }).click();
    await expect(page.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue('קונפליקט מיובא');

    // Duplicate, then archive the copy and find it under "Archived".
    await page.getByRole('button', { name: 'פעולות נוספות' }).click();
    await page.getByRole('menuitem', { name: 'שכפול' }).click();
    await expect(page.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveValue(
      'קונפליקט מיובא (עותק)',
    );
    await page.getByRole('button', { name: 'פעולות נוספות' }).click();
    await page.getByRole('menuitem', { name: 'העברה לארכיון' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'העברה לארכיון' }).click();
    await expect(page.getByText('הסימולציה בארכיון')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveAttribute('readonly');

    await page.getByRole('link', { name: 'הסימולציות שלי' }).click();
    await page.getByText('בארכיון', { exact: false }).first().click();
    const table = page.getByRole('table', { name: 'רשימת הסימולציות' });
    await expect(table.getByRole('link', { name: 'קונפליקט מיובא (עותק)' })).toBeVisible();
  });

  test('opens built-in examples read-only', async ({ page }) => {
    await page.goto('/simulations/feedback-missed-deadlines/edit');
    await expect(page.getByText('זו דוגמה מובנית')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'שם הסימולציה' })).toHaveAttribute('readonly');
    await page.getByRole('tab', { name: 'התנהגות' }).click();
    await expect(page.getByRole('heading', { name: 'כללי התנהגות' })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });
});
