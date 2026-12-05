import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  workers: 1,
  timeout: process.platform === 'win32' ? 900_000 : 360_000,
  expect: { timeout: 60_000 },
  outputDir: '../../test-results/e2e',
  use: {
    actionTimeout: 30_000,
    baseURL: 'http://127.0.0.1:4183',
    timezoneId: 'America/Sao_Paulo',
    locale: 'pt-BR',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'celular', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: 'node --import tsx tests/e2e/server.mjs',
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    url: 'http://127.0.0.1:4183/health',
    timeout: process.platform === 'win32' ? 360_000 : 120_000,
  },
});
