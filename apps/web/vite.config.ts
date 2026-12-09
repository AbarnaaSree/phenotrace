import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const contracts = fileURLToPath(new URL('../../contracts', import.meta.url));
const db = fileURLToPath(new URL('../../db', import.meta.url));

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@contracts': contracts } },
  server: { fs: { allow: ['.', contracts, db] } },
  worker: { format: 'es' },
  // CSP font-src 'self' forbids data: URIs, so never inline assets.
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
