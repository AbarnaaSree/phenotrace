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
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('agent-replay')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('tour')).toHaveCount(0);
  c.expectNone();
});

test('the hands-free demo plays every step by itself and ends on the agent replay', async ({ page }) => {
  test.setTimeout(150_000);
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);
  await page.getByTestId('demo-start').click();
  await expect(page.getByTestId('tour')).toContainText('1 of 5');
  await expect(page.getByTestId('lane').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('identical')).toContainText('identical ✓', { timeout: 30_000 });
  await expect(page.getByTestId('cypher-drawer')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('tour')).toContainText('5 of 5', { timeout: 30_000 });
  await expect(page.getByTestId('agent-call').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('net-count')).toContainText('Network since ready: 0');
  c.expectNone();
});
