import { expect, test } from '@playwright/test';
import { waitReady, watchConsole } from './helpers';

test('keyboard path: Tab to a preset, Enter, open Cypher, Escape closes it', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);

  const card = page.getByTestId('preset-card').first();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab');
    if (await card.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('result-row').first()).toBeVisible();

  const cypher = page.getByRole('button', { name: 'Cypher' });
  await cypher.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('cypher-drawer')).toContainText('MATCH');
  await expect(page.getByTestId('cypher-drawer')).toContainText('stored, not enforced');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('cypher-drawer')).toHaveCount(0);

  await page.getByRole('button', { name: 'Tour' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tour')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tour')).toHaveCount(0);
  c.expectNone();
});

test('tour runs to the end', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);
  await page.getByRole('button', { name: 'Tour' }).click();
  await expect(page.getByTestId('result-row').first()).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('lane').first()).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Do it for me' }).click();
  await expect(page.getByTestId('identical')).toContainText('identical ✓');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('cypher-drawer')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('tour')).toHaveCount(0);
  c.expectNone();
});
