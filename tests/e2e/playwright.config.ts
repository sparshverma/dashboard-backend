/**
 * Playwright config for the Sales + Hiring plugin regression suite.
 *
 * Lives outside of pnpm workspaces on purpose so it can be installed and run
 * ad hoc in CI without bloating the deployed application bundles.
 *
 * Install + run locally:
 *   npm i -D @playwright/test
 *   npx playwright install --with-deps chromium
 *   npx playwright test --config tests/e2e/playwright.config.ts
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL || "https://app.zitboard.dev",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
