import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const contracts = fileURLToPath(new URL('../../contracts', import.meta.url));

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@contracts': contracts } },
  server: { fs: { allow: ['.', contracts] } },
  worker: { format: 'es' },
  build: { target: 'es2022' },
});
