import { expect, test } from '@playwright/test';
import { loadPreset, waitReady, watchConsole } from './helpers';

test('every preset ranks and tied rows never show #1', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);
  const n = await page.getByTestId('preset-card').count();
  expect(n).toBe(6);
  let sawTie = false;
  for (let i = 0; i < n; i++) {
    await loadPreset(page, i);
    for (const row of await page.getByTestId('result-row').all()) {
      const rank = (await row.getByTestId('rank').innerText()).trim();
      const tied = (await row.getAttribute('data-tied')) === 'true';
      expect(rank).not.toContain('#');
      if (tied) {
        sawTie = true;
        expect(rank).toMatch(/^=\d+$/);
        await expect(row).toContainText('tied with');
      } else {
        expect(rank).toMatch(/^\d+$/);
      }
    }
  }
  expect(sawTie, 'at least one preset exercises ties').toBe(true);
  c.expectNone();
});

test('search adds a finding and the ranking changes', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);
  await loadPreset(page, 0);
  const before = await page.getByTestId('results').textContent() ?? '';
  await page.getByLabel('Search findings').fill('seizure');
  await page.getByRole('button', { name: /Add .* as present/ }).first().click();
  await expect(page.getByTestId('results')).not.toHaveText(before);
  c.expectNone();
});
