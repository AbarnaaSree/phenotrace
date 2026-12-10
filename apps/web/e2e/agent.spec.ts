import { expect, test } from '@playwright/test';
import { waitReady, watchConsole } from './helpers';

test('agent replay re-runs the 19 recorded tool calls in the tab with zero network', async ({ page }) => {
  const c = watchConsole(page);
  await page.goto('/');
  await waitReady(page);
  await page.getByRole('button', { name: '5. Agent' }).click();
  await page.getByTestId('agent-replay').click();
  await expect(page.getByText('How I would state the conclusion')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('agent-call')).toHaveCount(19);
  await expect(page.locator('.acall.error')).toHaveCount(0);
  await page.getByTestId('agent-call').nth(13).click();
  await expect(page.getByTestId('agent-call').nth(13)).toContainText('Wolf-Hirschhorn syndrome');
  await expect(page.getByTestId('net-count')).toContainText('Network since ready: 0');
  c.expectNone();
});

// The Claude API is mocked: CI never holds a key and never calls the real API.
test('agent live mode runs the tool loop through the Messages API', async ({ page }) => {
  const requests: { headers: Record<string, string>; body: { model: string; messages: { role: string; content: unknown }[]; tools: { name: string }[] } }[] = [];
  await page.route('https://api.anthropic.com/v1/messages', async (route) => {
    requests.push({ headers: route.request().headers(), body: route.request().postDataJSON() });
    const first = requests.length === 1;
    const body = first
      ? { content: [{ type: 'tool_use', id: 't1', name: 'search_phenotypes', input: { text: 'cleft palate' } }, { type: 'tool_use', id: 't2', name: 'graph_query', input: { cypher: 'CREATE (:X)' } }], stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 } }
      : { content: [{ type: 'text', text: 'Cleft palate is **HP:0000175**.' }], stop_reason: 'end_turn', usage: { input_tokens: 20, output_tokens: 5 } };
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  await page.goto('/');
  await waitReady(page);
  // A returning visitor is served by the service worker: the API call must still pass straight through it.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await waitReady(page);
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await page.getByRole('button', { name: '5. Agent' }).click();
  await page.getByRole('tab', { name: /Live/ }).click();
  await expect(page.getByTestId('agent-send')).toBeDisabled();
  await page.getByTestId('agent-key').fill('sk-ant-placeholder');
  await page.getByTestId('agent-send').click();
  await expect(page.getByText('Cleft palate is')).toBeVisible();

  expect(requests).toHaveLength(2);
  const h = requests[0].headers;
  expect(h['x-api-key']).toBe('sk-ant-placeholder');
  expect(h['anthropic-dangerous-direct-browser-access']).toBe('true');
  expect(requests[0].body.model).toBe('claude-opus-5-5');
  expect(requests[0].body.tools.map((t) => t.name)).toContain('what_if');
  // Both tool results return in one user message; the refused write comes back as an error result.
  const results = requests[1].body.messages[2].content as { tool_use_id: string; is_error?: boolean; content: string }[];
  expect(results.map((r) => r.tool_use_id)).toEqual(['t1', 't2']);
  expect(results[0].content).toContain('HP:0000175');
  expect(results[1].is_error).toBe(true);
  // The key is never persisted.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).not.toContain('sk-ant');
});

test('agent live mode shows a rejected key as a readable error', async ({ page }) => {
  await page.route('https://api.anthropic.com/v1/messages', (route) => route.fulfill({
    status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }),
  }));
  await page.goto('/');
  await waitReady(page);
  await page.getByRole('button', { name: '5. Agent' }).click();
  await page.getByRole('tab', { name: /Live/ }).click();
  await page.getByTestId('agent-key').fill('sk-ant-wrong');
  await page.getByTestId('agent-send').click();
  await expect(page.getByTestId('agent-error')).toContainText('The API key was rejected');
});
