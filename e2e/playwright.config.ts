import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { ROOT, SITE } from './database';

const out = path.join(ROOT, 'data', 'e2e');

export default defineConfig({
  testDir: __dirname,
  outputDir: path.join(out, 'results'),
  reporter: [['./summary.ts'], ['html', { outputFolder: path.join(out, 'report'), open: 'never' }]],
  // The three flows use different people and products, so they can run side by side.
  workers: 3,
  retries: 0,
  // Patient, so that a busy computer does not look like a broken site.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: SITE,
    // The browser that is already installed; nothing is downloaded.
    channel: process.env.E2E_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'),
    actionTimeout: 20_000,
  },
  webServer: { command: 'npx tsx e2e/server.ts', cwd: ROOT, url: `${SITE}/api/health`, reuseExistingServer: false, timeout: 90_000, stdout: 'ignore', stderr: 'pipe' },
});
