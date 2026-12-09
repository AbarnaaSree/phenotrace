import { expect, test } from '@playwright/test';
import { loadPreset, waitReady, watchConsole } from './helpers';

test('what-if flip changes the ranking and discard restores it', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);
  await loadPreset(page, 0);
  const before = await page.getByTestId('results').textContent() ?? '';

  await page.getByRole('button', { name: '3. What-If' }).click();
  await page.getByRole('button', { name: 'Start what-if' }).click();
  await expect(page.getByTestId('tx-banner')).toContainText('Relate transaction open · nothing saved yet');
  await expect(page.getByTestId('tx-banner')).toContainText(/classify: w/);

  await page.getByTestId('chip-obs').first().getByRole('button').first().click();
  await expect(page.getByTestId('chip-excl')).toHaveCount(2);
  await expect(page.getByTestId('results')).not.toHaveText(before);

  await page.getByRole('button', { name: 'Discard (rollback)' }).click();
  await expect(page.getByTestId('identical')).toContainText('identical ✓');
  await expect(page.getByTestId('tx-banner')).toHaveCount(0);
  await expect(page.getByTestId('chip-excl')).toHaveCount(1);
  await expect(page.getByTestId('results')).toHaveText(before);
  c.expectNone();
});

test('why lanes add up to the score', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);
  await loadPreset(page, 0);
  await page.getByTestId('result-row').first().getByRole('button', { name: 'Why' }).click();
  await expect(page.getByTestId('lane').first()).toBeVisible();
  await expect(page.getByTestId('replay')).toContainText('✓');
  c.expectNone();
});

test('proof modal shows the frozen Test results, the verdict and the D12 sentence', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Proof' }).click();
  await expect(page.getByTestId('proof-table')).toContainText('PhenoTrace (Relate WASM)');
  await expect(page.getByTestId('proof-table')).toContainText('B4 Resnik BMA');
  await expect(page.getByTestId('proof-verdict')).toContainText('Pre-registered contrast');
  await expect(page.getByTestId('d12')).toContainText('we cannot rule out that curators used the same papers');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  c.expectNone();
});
