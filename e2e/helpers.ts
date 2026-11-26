import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Follows a creator navigation link, opening the drawer first when the rail is hidden. */
export async function navigateTo(page: Page, name: string | RegExp): Promise<void> {
  // The creator layout renders once the API has reported its mode (demo or Supabase).
  await page.locator('main#main').waitFor();
  const menuButton = page.getByRole('button', { name: 'פתיחת התפריט' });
  if (await menuButton.isVisible()) await menuButton.click();
  await page.getByRole('navigation', { name: 'ניווט ראשי' }).getByRole('link', { name }).click();
}

/** Fails on serious or critical WCAG 2.1 A/AA violations reported by axe-core. */
export async function expectNoSeriousA11yViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
    );
  expect(serious).toEqual([]);
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}
