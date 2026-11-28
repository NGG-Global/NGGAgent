import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations } from './helpers';

const fixture = (name: string) =>
  fileURLToPath(new URL(`./fixtures/knowledge/${name}`, import.meta.url));

/**
 * Text extraction runs in the browser (pdf.js with its worker, fflate, TextDecoder), so it
 * is checked in a real browser with fictional fixture files. In demo mode nothing is sent to
 * the server: the page only shows how the file would be read.
 */
test.describe('knowledge: reading files in the browser (demo mode)', () => {
  test('reads Hebrew PDF, Word and legacy text, identifies a scanned PDF and refuses PowerPoint', async ({
    page,
  }) => {
    const knowledgeRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/knowledge')) knowledgeRequests.push(request.url());
    });
    await page.goto('/knowledge');
    const reader = page.getByRole('region', { name: 'בדיקת קריאה בדפדפן' });
    const input = reader.locator('input[type="file"]');

    await input.setInputFiles(fixture('background-he.pdf'));
    await expect(reader.getByText('הטקסט נקרא')).toBeVisible();
    await expect(reader.getByText('2 עמודים, 2 עם טקסט')).toBeVisible();
    await expect(reader.locator('pre')).toContainText('דנה עובדת בחברה הבדויה');

    await input.setInputFiles(fixture('scanned-he.pdf'));
    await expect(reader.getByText('קובץ סרוק: נדרש OCR')).toBeVisible();
    await expect(reader.getByText(/אין שכבת טקסט/)).toBeVisible();

    await input.setInputFiles(fixture('procedure-he.docx'));
    await expect(reader.getByText('הטקסט נקרא')).toBeVisible();
    await expect(reader.locator('pre')).toContainText('דחופה | שעתיים');
    await expect(reader.getByText('טבלאות הומרו לשורות טקסט.')).toBeVisible();

    await input.setInputFiles(fixture('onboarding-he.pptx'));
    await expect(reader.getByText('הקובץ לא נקרא')).toBeVisible();
    await expect(reader.getByText(/סוג הקובץ אינו נתמך/)).toBeVisible();

    await input.setInputFiles(fixture('policy-he-1255.txt'));
    await expect(reader.locator('pre')).toContainText('משמרת כפולה מחייבת אישור מראש');

    await input.setInputFiles(fixture('not-a-pdf.pdf'));
    await expect(reader.getByText('הקובץ לא נקרא')).toBeVisible();

    await expectNoHorizontalScroll(page);
    await expectNoSeriousA11yViolations(page);
    expect(knowledgeRequests).toEqual([]);
  });
});
