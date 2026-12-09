// Copy the built seed + manifest into public/data/ (gitignored) so dev, preview and the build serve them.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../../', import.meta.url).pathname;
const src = ['data/seed', 'data/build'].map((d) => join(root, d)).find((d) => existsSync(join(d, 'seed-mode-a.json.gz')));
if (!src) {
  if (process.env.CI && process.env.PT_REQUIRE_SEED !== '1') {
    console.warn('no seed: building the shell without data (CI gate build only)');
    process.exit(0);
  }
  console.error('no seed: run `make data seed` first');
  process.exit(1);
}
const out = new URL('../public/data/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
copyFileSync(join(src, 'seed-mode-a.json.gz'), join(out, 'seed-mode-a.bin')); // same bytes; see relate.worker.ts
copyFileSync(join(src, 'manifest.json'), join(out, 'manifest.json'));
console.log(`staged seed from ${src}`);
