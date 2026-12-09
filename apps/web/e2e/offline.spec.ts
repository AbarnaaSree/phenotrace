import { expect, test } from '@playwright/test';
import { waitReady } from './helpers';

// Needs sw.js (owned by the Engine). Without it the offline reload fails at the page request.
// Remove `fixme` once sw.js is merged.
test.fixme('offline reload reaches ready', async ({ page, context }) => {
  await page.goto('/');
  await waitReady(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await waitReady(page);
  await expect(page.getByTestId('net-count')).toContainText('Network since ready: 0');
});
