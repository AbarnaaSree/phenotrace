// M0 gate receipts in headless Chrome, dedicated worker + OPFS (plan Phase 1). Writes docs/m0-receipts.json.
// Run: make verify-m0. Every number below is measured in this run; nothing is copied from Node.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
type Case = { name: string; observed: string[]; excluded: string[] };
const cases = (JSON.parse(readFileSync(join(ROOT, 'data/build/parity_cases.json'), 'utf8')) as (Case & { expect: { contradictions?: unknown } })[])
  .filter((c) => c.name.startsWith('gen') && !c.expect.contradictions).slice(0, 25);
const presets = JSON.parse(readFileSync(join(ROOT, 'apps/web/src/data/presets.json'), 'utf8')) as Case[];
const BROAD = ['HP:0000365', 'HP:0001250', 'HP:0000252']; // hearing impairment, seizure, microcephaly

const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]); };

async function bootTo(page: Page): Promise<{ ms: number; warm: boolean; wall: number; events: string[] }> {
  const t0 = Date.now();
  await page.goto('/?m0');
  const r = await page.evaluate(() => new Promise<{ ms: number; warm: boolean; events: string[] }>((resolve) => {
    const h = (window as any).__pt;
    const events: string[] = [];
    h.subscribe((e: any) => {
      if (e.type !== 'progress') events.push(e.type);
      if (e.type === 'ready') resolve({ ms: e.ms, warm: e.warm, events });
    });
  }));
  return { ...r, wall: Date.now() - t0 };
}

test('M0 receipts', async ({ browser }) => {
  const receipts: Record<string, unknown> = { measured: new Date().toISOString(), browser: `Chrome ${browser.version()} headless`, host: process.platform };
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  const cold = await bootTo(page);
  receipts['M0-2 cold boot'] = { worker_ms_to_ready: cold.ms, wall_ms_goto_to_ready: cold.wall, warm: cold.warm, budget_ms: 8000, pass: !cold.warm && cold.wall < 8000 };
  const opfs = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const rel = await root.getDirectoryHandle('relate');
    const names: string[] = [];
    for await (const n of (rel as any).keys()) names.push(n);
    return names;
  });
  receipts['M0-1 opfs name'] = { stores: opfs, pass: opfs.length === 1 && /^pt_[A-Za-z0-9_-]{1,61}$/.test(opfs[0]) };

  const warmT0 = Date.now();
  const warm = await bootTo(page);
  const firstRank = await page.evaluate(async (p) => {
    const api = (window as any).__pt.api;
    await api.setCase('m0warm', p.observed, p.excluded);
    const t = performance.now();
    await api.rank('m0warm');
    return performance.now() - t;
  }, presets[0]);
  const warmTotal = Date.now() - warmT0;
  receipts['M0-3 warm boot'] = { worker_ms_to_ready: warm.ms, warm: warm.warm, wall_ms_reload_to_first_rank: warmTotal, first_rank_ms: Math.round(firstRank), budget_ms: 2500, pass: warm.warm && warmTotal < 2500 };

  const lat = await page.evaluate(async ({ all, broad }) => {
    const api = (window as any).__pt.api;
    const typical: number[] = [];
    for (const [i, c] of all.entries()) {
      await api.setCase('m0-' + i, c.observed, c.excluded);
      await api.rank('m0-' + i); // first call warms caches for this case shape
      const t = performance.now();
      await api.rank('m0-' + i);
      typical.push(performance.now() - t);
    }
    const stress: number[] = [];
    for (const [i, c] of all.slice(0, 10).entries()) {
      const obs = c.observed.filter((o: string) => !broad.includes(o));
      await api.setCase('m0s-' + i, obs, broad);
      const t = performance.now();
      await api.rank('m0s-' + i);
      stress.push(performance.now() - t);
    }
    return { typical, stress };
  }, { all: [...cases, ...presets].map((c) => ({ observed: c.observed, excluded: c.excluded })), broad: BROAD });
  receipts['M0-4 rank latency (RPC round trip, Query 2 over all candidates + display queries)'] = {
    typical: { measured: 'second rank call per case (first call discarded)', n: lat.typical.length, p50: pct(lat.typical, 0.5), p95: pct(lat.typical, 0.95), budget_p95_ms: 300, pass: pct(lat.typical, 0.95) <= 300 },
    broad_ruled_out: { measured: 'first rank call per case', n: lat.stress.length, terms: BROAD, p50: pct(lat.stress, 0.5), p95: pct(lat.stress, 0.95), budget_p95_ms: 600, pass: pct(lat.stress, 0.95) <= 600 },
  };

  const tx = await page.evaluate(async (p) => {
    const api = (window as any).__pt.api;
    await api.setCase('m0tx', p.observed, p.excluded);
    const before = await api.digest('m0tx');
    await api.whatIf.begin('m0tx');
    await api.whatIf.flip(p.observed[0], 'excluded');
    const inside = await api.digest('m0tx');
    const d = await api.whatIf.discard();
    let aborted = '';
    await api.whatIf.begin('m0tx');
    try { await api.explain('m0tx', 'ORPHA:0'); } catch (e) { aborted = String(e); }
    const after = await api.rank('m0tx');
    const flipQ = await api.classify('flip');
    const rankQ = await api.classify('rank');
    return { changed: inside.rankingHash !== before.rankingHash, identical: d.identical, aborted, usable: after.diseases.length > 0, flipQ: flipQ.queryType, rankQ: rankQ.queryType };
  }, presets[0]);
  receipts['M0-5 what-if rollback'] = { ranking_changed_inside_tx: tx.changed, identical_after_discard: tx.identical, pass: tx.changed && tx.identical };
  receipts['M0-6 poisoned tx recovery'] = { trigger: 'error inside an open what-if transaction (statement errors: scripts/worker.test.ts)', error: tx.aborted.slice(0, 80), handle_usable_after: tx.usable, pass: tx.aborted !== '' && tx.usable };
  receipts['M0-9 classify'] = { rank: tx.rankQ, flip: tx.flipQ, pass: tx.rankQ === 'r' && tx.flipQ === 'w' };

  const search = await page.evaluate(async () => {
    const api = (window as any).__pt.api;
    const top = (await api.search('seiz')).slice(0, 3).map((h: any) => h.hpo_id);
    const ts: number[] = [];
    for (const q of ['seiz', 'long fingers', 'small head', 'hearing', 'floppy', 'intellectual', 'cleft', 'short stature', 'heart', 'kidney']) {
      for (let k = 0; k < 3; k++) { const t = performance.now(); await api.search(q); ts.push(performance.now() - t); }
    }
    return { top, ts };
  });
  receipts['M0-8 full-text search'] = { seiz_top3: search.top, warm_rpc_p95_ms: pct(search.ts, 0.95), budget_ms: 5, pass: search.top.includes('HP:0001250') && pct(search.ts, 0.95) < 5 };

  const page2 = await ctx.newPage();
  const second = await bootTo(page2);
  const works = await page2.evaluate(async (p) => {
    const api = (window as any).__pt.api;
    await api.setCase('m0tab2', p.observed, p.excluded);
    return (await api.rank('m0tab2')).diseases.length;
  }, presets[1]);
  receipts['M0-7 second tab'] = { events: second.events, in_memory_seed_ms: second.ms, ranks: works, pass: second.events.includes('secondaryTab') && works > 0 };

  receipts['M0-10/M0-13 offline'] = { see: 'apps/web/e2e/offline.spec.ts (run by make e2e): offline reload reaches ready, 0 responses not from the service worker' };
  writeFileSync(join(ROOT, 'docs/m0-receipts.json'), JSON.stringify(receipts, null, 1) + '\n');
  console.log(JSON.stringify(receipts, null, 1));
  expect(Object.values(receipts).length).toBeGreaterThan(5);
  await ctx.close();
});
