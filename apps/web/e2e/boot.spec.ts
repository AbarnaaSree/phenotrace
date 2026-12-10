import { expect, test } from '@playwright/test';
import { waitReady, watchConsole } from './helpers';

test('no ranking before ready, then ready is reached', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await expect(page.getByTestId('boot-panel')).toContainText('no server');
  await expect(page.getByText('Ranking unlocks in a few seconds')).toBeVisible();
  for (const card of await page.getByTestId('preset-card').all()) await expect(card).toBeDisabled();
  await expect(page.getByTestId('result-row')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tour' })).toBeDisabled();
  await expect(page.getByTestId('mode-pill')).not.toContainText('NaN');

  await waitReady(page);
  await expect(page.getByText('Ranking unlocks in a few seconds')).toHaveCount(0);
  await expect(page.getByTestId('mode-pill')).toContainText(/Orphanet CC-BY · [\d,]+ diseases/);
  await expect(page.getByTestId('credits')).toContainText(/This product is using the Human Phenotype Ontology \(release \d{4}-\d{2}-\d{2}\)/);
  await expect(page.getByText('Research use only — not for diagnosis')).toBeVisible();
  await expect(page.getByTestId('net-count')).toContainText('Network since ready: 0');
  c.expectNone();
});
