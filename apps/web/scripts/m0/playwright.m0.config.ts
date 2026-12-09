import { defineConfig } from '@playwright/test';

const PORT = 4174;
export default defineConfig({
  testDir: '.',
  testMatch: 'm0.spec.ts',
  timeout: 300_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, channel: 'chrome', headless: true },
  webServer: { command: `npx vite preview --port ${PORT} --strictPort`, cwd: '../..', url: `http://localhost:${PORT}`, timeout: 120_000 },
});
