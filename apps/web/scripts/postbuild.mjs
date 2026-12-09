// After vite build: list every file in dist/ for the service worker and stamp its cache name with
// the manifest seed hash plus a digest of the file list, so a new build or seed replaces the cache (M0-13).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const files = walk(dist).map((f) => relative(dist, f)).filter((f) => f !== 'sw.js').sort();
const h = createHash('sha256');
for (const f of files) h.update(f).update(readFileSync(join(dist, f)));
const hash = h.digest('hex').slice(0, 16);
const sw = readFileSync(join(dist, 'sw.js'), 'utf8')
  .replace("'__PT_HASH__'", JSON.stringify(hash))
  .replace("['__PT_ASSETS__']", JSON.stringify(['./', ...files.map((f) => './' + f)]));
writeFileSync(join(dist, 'sw.js'), sw);
console.log(`sw.js: ${files.length} assets, cache pt-${hash}`);
