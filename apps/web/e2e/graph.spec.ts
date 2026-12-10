import { expect, test } from '@playwright/test';
import { waitReady, watchConsole } from './helpers';

test('graph console: a read draws a graph, a node expands, a write is rolled back', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);
  await page.getByRole('button', { name: '4. Graph' }).click();

  await page.getByRole('button', { name: 'One disease, its findings and genes' }).click();
  await expect(page.getByTestId('cypher-status')).toContainText('ran read-only');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  const before = await page.getByTestId('graph-node').count();
  expect(before).toBeGreaterThan(10);

  // Expand a phenotype: its other diseases join the drawing.
  await page.getByRole('button', { name: 'Phenotype: Cleft palate' }).click();
  await expect(page.getByTestId('node-detail')).toContainText('HP:0000175');
  await page.getByTestId('node-expand').click();
  await expect.poll(() => page.getByTestId('graph-node').count()).toBeGreaterThan(before);

  await page.getByRole('button', { name: 'Try a write (rolled back)' }).click();
  await expect(page.getByTestId('cypher-status')).toContainText('rolled back');
  await expect(page.getByTestId('rollback-proof')).toContainText('the same as before');

  // The rename never persisted.
  await page.getByTestId('cypher-input').fill("MATCH (d:Disease {canonical_id: 'ORPHA:245'}) RETURN d.name AS name");
  await page.getByTestId('cypher-run').click();
  await page.getByRole('tab', { name: 'Table' }).click();
  await expect(page.locator('.gtable')).toContainText('Nager syndrome');

  // Errors are shown, not thrown.
  await page.getByTestId('cypher-input').fill('MATCH (n RETURN n');
  await page.getByTestId('cypher-run').click();
  await expect(page.getByTestId('cypher-error')).toBeVisible();
  await expect(page.getByTestId('net-count')).toContainText('Network since ready: 0');
  c.expectNone();
});
