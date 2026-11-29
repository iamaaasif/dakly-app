import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  forbidOnly: true,
  reporter: [['list']],
  outputDir: './test-results',
  // A phone on a slow network is the case that matters for this widget.
  use: {
    ...devices['Pixel 7'],
    // CI installs its own browser; a machine with one already can point at it.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
});
