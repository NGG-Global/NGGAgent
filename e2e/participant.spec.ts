import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations } from './helpers';

test.describe('participant workspace (deterministic mock, real Worker)', () => {
  test('briefing → conversation → end → feedback report with evidence citations', async ({
    page,
  }) => {
    await page.goto('/p/feedback-missed-deadlines');
    await expect(
      page.getByRole('heading', { level: 1, name: 'שיחת משוב: עמידה בלוחות זמנים' }),
    ).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'ניווט ראשי' })).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    await expectNoSeriousA11yViolations(page);

    await page.getByRole('button', { name: 'התחלת השיחה' }).click();
    const input = page.getByRole('textbox', { name: 'הודעה' });
    const transcript = page.getByRole('list', { name: 'תמליל השיחה' });
    await expect(transcript.getByRole('listitem')).toHaveCount(1);

    await input.fill('רציתי לדבר על הגרסה שהתעכבה בשבוע שעבר וההשפעה שלה על הלקוח.');
    await input.press('Enter');
    // Wait for the character's reply itself (utterance 3): while it is on its way, the typing
    // row is also a list item, and over a real network that takes a moment.
    await expect(page.locator('#utterance-3')).toBeVisible();
    await expect(transcript.getByRole('listitem')).toHaveCount(3);
    await input.fill('אני מבין שזה לא פשוט. מה קורה אצלך בתקופה האחרונה?');
    await input.press('Enter');
    await expect(page.locator('#utterance-5')).toBeVisible();
    await expect(transcript.getByRole('listitem')).toHaveCount(5);
    await expect(page.getByText(/עמדת הדמות/)).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    await expectNoSeriousA11yViolations(page);

    await page.getByRole('button', { name: 'סיום השיחה' }).click();
    await page
      .getByRole('dialog', { name: 'לסיים את השיחה?' })
      .getByRole('button', { name: 'סיום וקבלת משוב' })
      .click();

    await expect(page.getByRole('heading', { level: 1, name: 'המשוב האישי' })).toBeVisible();
    await expect(page.getByTestId('overall-score')).toHaveText(/^\d{1,3}$/);
    await expect(page.getByText(/משוב מדומה/)).toBeVisible();

    const citation = page.getByRole('button', { name: /הצגת תור \d+ בתמליל/ }).first();
    await citation.click();
    await expect(citation).toHaveAttribute('aria-pressed', 'true');
    // Let the 150 ms colour transition finish so axe measures the settled state.
    await expect(citation).toHaveCSS('background-color', 'rgb(196, 0, 111)');
    await expect(page.locator('li[aria-current="true"]')).toHaveCount(1);
    await expectNoHorizontalScroll(page);
    await expectNoSeriousA11yViolations(page);
  });

  test('is deterministic: the same opening message gets the same reply', async ({ page }) => {
    const replies: string[] = [];
    for (let run = 0; run < 2; run += 1) {
      await page.goto('/p/service-delayed-order/conversation');
      await page.evaluate(() => window.sessionStorage.clear());
      await page.reload();
      await page
        .getByRole('textbox', { name: 'הודעה' })
        .fill('אני מבינה את התסכול. מה הכי חשוב לך עכשיו?');
      await page.getByRole('button', { name: 'שליחה' }).click();
      // Utterance 3 is the character's reply (1 is the opening line, 2 the learner's message).
      const reply = page.locator('#utterance-3');
      await expect(reply).toBeVisible();
      replies.push((await reply.textContent()) ?? '');
    }
    expect(replies[0]).not.toBe('');
    expect(replies[1]).toBe(replies[0]);
  });

  test('keeps drafts out of the participant workspace', async ({ page }) => {
    await page.goto('/p/conflict-shared-resources');
    await expect(page.getByText('הפריט המבוקש לא נמצא.')).toBeVisible();
  });
});
