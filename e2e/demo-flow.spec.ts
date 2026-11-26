import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations, navigateTo } from './helpers';

test.describe('demo simulation (deterministic mock, real Worker)', () => {
  test('runs a full conversation and shows a clearly labelled simulated evaluation', async ({
    page,
  }) => {
    await page.goto('/');
    await navigateTo(page, /סימולציות/);

    const card = page.getByRole('listitem').filter({ hasText: 'שיחת משוב: עמידה בלוחות זמנים' });
    await card.getByRole('link', { name: 'התחלת הסימולציה' }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: 'שיחת משוב: עמידה בלוחות זמנים' }),
    ).toBeVisible();
    await expect(page.getByText('תגובות מדומות')).toBeVisible();
    await expect(page.getByText('היי, ראיתי שנקבעה לנו פגישה. הכול בסדר?')).toBeVisible();
    await expectNoHorizontalScroll(page);

    const input = page.getByRole('textbox', { name: 'הודעה' });
    const transcript = page.getByTestId('transcript');

    await input.fill('אני מבין שזו תקופה לא פשוטה. מה קורה אצלך בזמן האחרון?');
    await page.getByRole('button', { name: 'שליחה' }).click();
    await expect(transcript.getByRole('listitem')).toHaveCount(3);
    await expect(page.getByText('תורות שנותרו: 7')).toBeVisible();
    await expect(page.getByText(/עמדת הדמות/)).toContainText('ניטרלית');

    await input.fill('איך אפשר לעזור? בוא נסכם צעדים להמשך ונקבע מעקב בעוד שבועיים.');
    await input.press('Enter');
    await expect(transcript.getByRole('listitem')).toHaveCount(5);

    await expectNoSeriousA11yViolations(page);

    await page.getByRole('button', { name: 'סיום וקבלת הערכה' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'הערכת השיחה' })).toBeVisible();
    await expect(page.getByText(/הערכה מדומה/)).toBeVisible();
    await expect(page.getByTestId('overall-score')).toHaveText(/^\d{1,3}$/);
    await expect(page.getByRole('heading', { level: 3, name: 'הקשבה ואמפתיה' })).toBeVisible();

    await page.getByRole('button', { name: 'התחלה מחדש' }).click();
    await expect(transcript.getByRole('listitem')).toHaveCount(1);
  });

  test('is deterministic: the same opening message gets the same reply', async ({ page }) => {
    const replies: string[] = [];
    for (let run = 0; run < 2; run += 1) {
      await page.goto('/simulations/service-delayed-order/play');
      await page
        .getByRole('textbox', { name: 'הודעה' })
        .fill('אני מבינה את התסכול. מה הכי חשוב לך עכשיו?');
      await page.getByRole('button', { name: 'שליחה' }).click();
      const reply = page.getByTestId('transcript').getByRole('listitem').nth(2);
      await expect(reply).toBeVisible();
      replies.push((await reply.textContent()) ?? '');
    }
    expect(replies[0]).not.toBe('');
    expect(replies[1]).toBe(replies[0]);
  });

  test('shows a not-found message for an unknown simulation', async ({ page }) => {
    await page.goto('/simulations/does-not-exist/play');
    await expect(page.getByText('הפריט המבוקש לא נמצא.')).toBeVisible();
  });
});
