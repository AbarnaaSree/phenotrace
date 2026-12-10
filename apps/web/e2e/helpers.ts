import { expect, type Page } from '@playwright/test';

/** Collects console errors and page errors; call expectNoConsoleErrors at the end of a test. */
export function watchConsole(page: Page): { expectNone: () => void } {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return { expectNone: () => expect(errors, 'console errors').toEqual([]) };
}

export async function waitReady(page: Page): Promise<void> {
  await expect(page.getByTestId('boot-panel')).toContainText('Ready', { timeout: 60_000 }); // a cold seed on a shared CI runner can pass 20 s
  await expect(page.getByTestId('preset-card').first()).toBeEnabled();
}

export async function loadPreset(page: Page, index: number): Promise<void> {
  await page.getByTestId('preset-card').nth(index).click();
  await expect(page.getByTestId('results-pane')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByTestId('result-row').first()).toBeVisible();
}
