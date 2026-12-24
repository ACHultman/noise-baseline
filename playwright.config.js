import { defineConfig, devices } from "@playwright/test";

// SITE_URL points the same tests at a deployed copy, e.g. https://achultman.github.io/noise-baseline/
const live = process.env.SITE_URL;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { baseURL: live ?? "http://127.0.0.1:4391/" },
  webServer: live ? undefined : { command: "node scripts/serve.mjs site", url: "http://127.0.0.1:4391/", reuseExistingServer: false },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
