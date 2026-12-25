import { defineConfig, devices } from '@playwright/test';

// Browser tests against the real app files and a FAKE Supabase (e2e/fakeBackend.js). Nothing reaches the live project.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4173', serviceWorkers: 'block', trace: 'retain-on-failure' },
  // Phone only: the shop uses the app on phones.
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: 'npx --yes http-server@14.1.1 -c-1 -s -p 4173 .',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
});
