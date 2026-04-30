/**
 * Sales + Hiring Plugin Regression — Playwright E2E
 *
 * Verifies that the Desktop Home, Sales Analytics and Hiring Analytics pages
 * never render the hard "red error" card for an onboarded test tenant. The
 * three failures captured on 2026-04-30 (see plan file) all manifested as a
 * red error card with a Retry button — so this spec specifically asserts that
 * card is NOT visible on each page.
 *
 * Required env (set in CI or in a local .env):
 *   E2E_BASE_URL          e.g. https://app.zitboard.dev (no trailing slash)
 *   E2E_API_BASE          e.g. https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io/api
 *   E2E_ACCESS_TOKEN      bearer token for an onboarded test tenant
 *   E2E_TENANT_ID         tenantId for that user
 *   E2E_ROLE              defaults to "admin"
 *
 * Run with:
 *   npx playwright test tests/e2e/sales-hiring-plugin.spec.ts
 *
 * Playwright is intentionally NOT a hard dependency in the repo `package.json`
 * — install on demand:
 *   npm i -D @playwright/test && npx playwright install --with-deps chromium
 */
import { test, expect, type Page } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL?.replace(/\/+$/, "") || "https://app.zitboard.dev";
const API_BASE = process.env.E2E_API_BASE?.replace(/\/+$/, "") || `${BASE_URL}/api`;
const ACCESS_TOKEN = process.env.E2E_ACCESS_TOKEN || "";
const TENANT_ID = process.env.E2E_TENANT_ID || "";
const ROLE = process.env.E2E_ROLE || "admin";

const skipReason =
  !ACCESS_TOKEN || !TENANT_ID
    ? "E2E_ACCESS_TOKEN and E2E_TENANT_ID must be set to run regression e2e"
    : null;

test.describe("Sales + Hiring plugin regression", () => {
  test.skip(Boolean(skipReason), skipReason ?? "");

  test.beforeEach(async ({ page }) => {
    // Inject auth context the same way the production frontend would after
    // bridge login. This avoids depending on the OAuth flow in CI.
    await page.addInitScript(
      ({ token, tenantId, role }) => {
        try {
          window.localStorage.setItem("dashboard.access_token", token);
          window.localStorage.setItem("dashboard.tenant_id", tenantId);
          window.localStorage.setItem("dashboard.role", role);
        } catch {
          // ignore
        }
      },
      { token: ACCESS_TOKEN, tenantId: TENANT_ID, role: ROLE },
    );
  });

  async function assertNoHardError(page: Page) {
    // The shared red error card uses role="alert" with a Retry button.
    const alert = page.getByRole("alert");
    if (await alert.count()) {
      const text = (await alert.first().innerText()).toLowerCase();
      expect(text, `Unexpected hard error card visible: ${text}`).not.toMatch(
        /failed to load|could not be loaded|please check connectivity|temporarily unavailable/,
      );
    }
  }

  test("Desktop Home does not show the hard 'Dashboard data could not be loaded' card", async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    expect(response?.status() ?? 0).toBeLessThan(500);
    await page.waitForLoadState("domcontentloaded");

    await expect(page.getByText(/Dashboard data could not be loaded/i)).toHaveCount(0);
    await assertNoHardError(page);
  });

  test("Sales Analytics page renders without the red Analytics Error card", async ({ page }) => {
    await page.goto(`${BASE_URL}/?panel=sales-analytics`, { waitUntil: "networkidle" });

    await expect(page.getByText(/Failed to load sales analytics/i)).toHaveCount(0);
    // Empty-state ("No sales records found...") is acceptable. Hard error is not.
    await assertNoHardError(page);
  });

  test("Hiring Analytics page renders without the red Analytics Error card", async ({ page }) => {
    await page.goto(`${BASE_URL}/?panel=hiring-analytics`, { waitUntil: "networkidle" });

    await expect(page.getByText(/Failed to load hiring analytics/i)).toHaveCount(0);
    await assertNoHardError(page);
  });

  test("Resilient API endpoints never return 5xx", async ({ request }) => {
    const endpoints = [
      "/analytics/sales-trend",
      "/analytics/sales-forecast",
      "/analytics/hiring-funnel",
      "/analytics/recommendations",
      "/hiring/analytics",
      "/sales/monthly",
      "/sales/categories",
      "/sales/categories/trends",
      "/sales/schema",
    ];

    for (const path of endpoints) {
      const res = await request.get(`${API_BASE}${path}`, {
        headers: {
          Authorization: `Bearer ${ACCESS_TOKEN}`,
          "x-tenant-id": TENANT_ID,
          "x-role": ROLE,
        },
      });

      expect(res.status(), `${path} returned ${res.status()}`).toBeLessThan(500);

      // If the status is 200 but the body is a typed failure envelope, ensure
      // it is well-formed. The dashboard relies on this contract.
      if (res.status() === 200) {
        const body = await res.json().catch(() => null);
        if (body && typeof body === "object" && body.partial === true) {
          expect(body).toMatchObject({
            ok: false,
            partial: true,
            errorCode: expect.any(String),
            sourceKey: expect.any(String),
          });
        }
      }
    }
  });

  test("/api/health/version is reachable and reports a commit", async ({ request }) => {
    const res = await request.get(`${API_BASE}/health/version`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      commit: expect.any(String),
      env: expect.any(String),
    });
  });
});
