import { defineConfig } from '@playwright/test';

// Set SMOKE_URL to test an already-running address (for example the published site); no local server starts then.
const external = process.env.SMOKE_URL;

export default defineConfig({
  testDir: 'tests/smoke',
  timeout: 90_000,
  reporter: 'list',
  use: { baseURL: external ? (external.endsWith('/') ? external : external + '/') : 'http://localhost:4173/' },
  webServer: external ? undefined : {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [{
    name: 'desktop',
    use: {
      browserName: 'chromium',
      viewport: { width: 1280, height: 720 },
      launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    },
  }],
});
