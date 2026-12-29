import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const workspace = fileURLToPath(new URL('../../', import.meta.url));
const baseURL = 'http://127.0.0.1:4177';

export default defineConfig({
  testDir: '.',
  workers: 1,
  outputDir: fileURLToPath(new URL('../../.nx/worknerve-browser-results', import.meta.url)),
  reporter: 'list',
  use: {
    baseURL,
    headless: true,
    channel: process.env.WORKNERVE_BROWSER_CHANNEL || 'chrome',
    viewport: { width: 360, height: 760 }
  },
  webServer: {
    command: 'pnpm exec vite --config tests/harness/browser/vite.config.mts',
    cwd: workspace,
    url: baseURL,
    reuseExistingServer: false
  }
});
