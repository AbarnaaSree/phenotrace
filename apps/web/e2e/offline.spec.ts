import { expect, test } from '@playwright/test';
import { loadPreset, waitReady, watchConsole } from './helpers';

// M0-10 / M0-13: after the first load the service worker serves the shell, wasm and seed; the store is in OPFS.
test('offline reload reaches ready and ranks with zero network', async ({ page, context }) => {
  await page.goto('/');
  await waitReady(page);
  await expect(page.getByTestId('store-line')).toContainText(/Seeded a persistent Relate store into OPFS .* OPFS folder relate\/pt_/);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const reachedNetwork: string[] = [];
  page.on('response', (r) => {
    if (!r.fromServiceWorker()) reachedNetwork.push(r.url());
  });
  await context.setOffline(true);
  const c = watchConsole(page);
  await page.reload();
  await waitReady(page);
  await expect(page.getByTestId('store-line')).toContainText(/Opened the persistent Relate store from OPFS .*no download, no reseed/);
  await loadPreset(page, 0);
  await expect(page.getByTestId('results')).not.toBeEmpty();
  await expect(page.getByTestId('net-count')).toContainText('Network since ready: 0');
  expect(reachedNetwork).toEqual([]);
  c.expectNone();
});
