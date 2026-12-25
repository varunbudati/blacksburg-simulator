import { defineConfig, devices } from '@playwright/test';

// Set SMOKE_URL to test an already-running address (for example the published site); no local server starts then.
const external = process.env.SMOKE_URL;

export default defineConfig({
  testDir: 'tests/smoke',
  timeout: 90_000,
  reporter: 'list',
  // The tests share one CPU-bound software renderer and two depend on real-time retries: parallel workers only slow them.
  // CI runs side by side on separate machines instead (--shard), which divides by test only when fullyParallel is on.
  workers: 1,
  fullyParallel: !!process.env.CI,
  use: { baseURL: external ? (external.endsWith('/') ? external : external + '/') : 'http://localhost:4173/' },
  webServer: external ? undefined : {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [{
    name: 'desktop',
    testIgnore: 'touch.spec.js',
    use: {
      browserName: 'chromium',
      viewport: { width: 1280, height: 720 },
      launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    },
  }, {
    name: 'phone',
    testMatch: ['touch.spec.js', 'map.spec.js', 'first-look.spec.js'],
    use: {
      ...devices['Pixel 7'],
      launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    },
  }],
});
