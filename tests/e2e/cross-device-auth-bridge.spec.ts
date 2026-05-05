/**
 * Cross-device Auth Bridge — Playwright E2E
 *
 * Covers the scenario where a user signs up on one device (phone / original
 * browser) and then tries to complete the flow — or logs in — on a DIFFERENT
 * device (MacBook, new browser tab with no cookies and no window.name).
 *
 * Scenarios tested:
 *  1. [REPRODUCES BUG] Callback page with empty window.name + no cookies
 *     → should NOT show "Refresh failed with 401"
 *     (this test FAILS before the fix, PASSES after)
 *
 *  2. Callback page with a valid ?bridge_token param (the fix)
 *     → should redirect to returnTo without 401
 *
 *  3. Login on a new device with existing email+password
 *     → Supabase session on new device → bridge → cookies set → /auth/me 200
 *
 * Required env (set in CI or local .env):
 *   E2E_BASE_URL      e.g. https://app.zitboard.dev
 *   E2E_API_BASE      e.g. https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io/api
 *   E2E_TEST_EMAIL    existing test user email
 *   E2E_TEST_PASSWORD existing test user password
 *   SUPABASE_URL      (same env as API, used to acquire Supabase token for scenario 3)
 *   SUPABASE_ANON_KEY (same env as API)
 *
 * Run with:
 *   npx playwright test tests/e2e/cross-device-auth-bridge.spec.ts \
 *     --config tests/e2e/playwright.config.ts
 */
import { test, expect, type Page, type BrowserContext } from "@playwright/test";

const BASE_URL = (process.env.E2E_BASE_URL || "https://app.zitboard.dev").replace(/\/+$/, "");
const API_BASE = (process.env.E2E_API_BASE || `${BASE_URL}/api`).replace(/\/+$/, "");
const TEST_EMAIL = process.env.E2E_TEST_EMAIL || "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD || "";
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const skipNoCredentials =
  !TEST_EMAIL || !TEST_PASSWORD
    ? "E2E_TEST_EMAIL and E2E_TEST_PASSWORD must be set to run cross-device auth bridge tests"
    : null;

const skipNoSupabase =
  !SUPABASE_URL || !SUPABASE_ANON_KEY
    ? "SUPABASE_URL and SUPABASE_ANON_KEY must be set to run Supabase token acquisition tests"
    : null;

/**
 * Acquire a fresh Supabase access token via REST (bypasses browser UI).
 * This simulates having a Supabase session ready on the new device.
 */
async function acquireSupabaseToken(email: string, password: string): Promise<string> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ email, password }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Supabase token acquisition failed (${res.status}): ${body}`);
  }

  const data = await res.json() as { access_token?: string };
  if (!data.access_token) {
    throw new Error("Supabase response missing access_token");
  }

  return data.access_token;
}

/**
 * Create a fresh browser context with NO cookies, NO localStorage, NO sessionStorage.
 * This simulates a completely new device / browser.
 */
async function freshDeviceContext(page: Page): Promise<void> {
  await page.context().clearCookies();
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.name = "";
  });
}

// ---------------------------------------------------------------------------
// Scenario 1 — Reproduces the bug
// A callback page visit with NO window.name AND NO cookies must NOT show
// "Refresh failed with 401". Before the fix this test fails (the error is
// shown). After the fix it should redirect to /login instead of showing the
// cryptic 401 message.
// ---------------------------------------------------------------------------
test.describe("Cross-device auth bridge — bug reproduction (Scenario 1)", () => {
  test(
    "callback page with no window.name and no cookies shows a redirect-to-login response, NOT a raw 401 error",
    async ({ page }) => {
      // Simulate a completely fresh device: no cookies, no storage, no window.name
      await freshDeviceContext(page);

      // Navigate directly to the callback page as if a link was opened on a new device
      await page.goto(`${BASE_URL}/auth/callback?returnTo=%2F`, { waitUntil: "domcontentloaded" });

      // Wait for the async effect to complete (max 15s)
      await page.waitForTimeout(3000);

      // ASSERTION 1: The raw 401 error message must NOT appear
      // This is the exact error string from callback/page.tsx thrown via:
      //   throw new Error(`Refresh failed with ${response.status}`)
      const rawError401 = page.getByText(/Refresh failed with 401/i);
      await expect(rawError401).toHaveCount(0, {
        message:
          "BUG DETECTED: 'Refresh failed with 401' is visible — window.name bridge fails cross-device. " +
          "The callback page must redirect to login instead of showing this raw error.",
      });

      // ASSERTION 2: The page should NOT be stuck on "Completing sign-in..."
      // indefinitely — it should have navigated away or shown a graceful message
      const stuckMessage = page.getByText(/completing sign.?in/i);
      // Give it time to resolve
      await page.waitForTimeout(2000);
      // If still showing "Completing sign-in..." after 5s total, the page is hung
      if (await stuckMessage.isVisible()) {
        throw new Error(
          "BUG DETECTED: Page is stuck on 'Completing sign-in...' — no fallback path was taken for fresh device.",
        );
      }

      // PASS condition: either redirected to /login or /auth/login (graceful fallback)
      // OR a user-friendly "Please sign in again" message is shown (not the raw 401)
      const currentUrl = page.url();
      const isLoginPage =
        currentUrl.includes("/login") ||
        currentUrl.includes("/auth/login") ||
        currentUrl.includes("/signin");

      const gracefulMessage = page.getByText(/sign in again|please try signing in|could not finish/i);
      const hasGracefulMessage = await gracefulMessage.count() > 0;

      expect(
        isLoginPage || hasGracefulMessage,
        `Expected redirect to login page or graceful message, but URL is "${currentUrl}" and no graceful message found.`,
      ).toBeTruthy();
    },
  );
});

// ---------------------------------------------------------------------------
// Scenario 2 — Fix verification
// Callback page with a valid ?bridge_token param should exchange the token
// for cookies and redirect to returnTo without any error.
// ---------------------------------------------------------------------------
test.describe("Cross-device auth bridge — bridge_token exchange (Scenario 2)", () => {
  test.skip(Boolean(skipNoCredentials), skipNoCredentials ?? "");
  test.skip(Boolean(skipNoSupabase), skipNoSupabase ?? "");

  test("callback page with valid bridge_token sets session and redirects to returnTo", async ({ page }) => {
    // Step 1: acquire a Supabase token as the test user (simulates login on original device)
    const supabaseToken = await acquireSupabaseToken(TEST_EMAIL, TEST_PASSWORD);

    // Step 2: call POST /auth/bridge-token directly (simulates ZitBoard calling it instead of window.name)
    const bridgeRes = await page.request.post(`${API_BASE}/auth/bridge-token`, {
      data: {
        accessToken: supabaseToken,
        tenantId: "app",
        role: "admin",
        supabaseUrl: SUPABASE_URL,
        supabaseAnonKey: SUPABASE_ANON_KEY,
      },
      headers: { "Content-Type": "application/json" },
    });

    expect(bridgeRes.ok(), `bridge-token endpoint returned ${bridgeRes.status()}`).toBeTruthy();

    const bridgeBody = await bridgeRes.json() as { bridgeToken?: string };
    expect(bridgeBody.bridgeToken, "Response must include bridgeToken").toBeTruthy();

    const bridgeToken = bridgeBody.bridgeToken!;

    // Step 3: simulate opening the callback URL on a FRESH device (no cookies)
    await freshDeviceContext(page);

    // Navigate to callback with bridge_token in URL
    await page.goto(
      `${BASE_URL}/auth/callback?bridge_token=${encodeURIComponent(bridgeToken)}&returnTo=%2F`,
      { waitUntil: "domcontentloaded" },
    );

    // Wait for redirect
    await page.waitForURL((url) => !url.pathname.startsWith("/auth/callback"), { timeout: 15_000 });

    // Should NOT show any error
    const errorCard = page.getByText(/could not finish signing you in|refresh failed|401/i);
    await expect(errorCard).toHaveCount(0);

    // Should have navigated away from the callback page
    const finalUrl = page.url();
    expect(finalUrl, "Should have redirected away from /auth/callback").not.toContain("/auth/callback");

    // Verify the session is live: /auth/me should return 200
    const meRes = await page.request.get(`${API_BASE}/auth/me`, {
      headers: { "Content-Type": "application/json" },
    });
    expect(meRes.ok(), `/auth/me returned ${meRes.status()} — cookies were not set correctly`).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Scenario 3 — Full login flow on a new device with existing account
// User already has an account; logs in with email+password on MacBook.
// Should complete the bridge and reach the dashboard without 401.
// ---------------------------------------------------------------------------
test.describe("Cross-device auth bridge — existing user login on new device (Scenario 3)", () => {
  test.skip(Boolean(skipNoCredentials), skipNoCredentials ?? "");
  test.skip(Boolean(skipNoSupabase), skipNoSupabase ?? "");

  test("existing user can log in on a new device and reach the dashboard", async ({ page }) => {
    // Simulate a completely fresh device
    await freshDeviceContext(page);

    // Step 1: acquire a Supabase token (simulates Supabase signInWithPassword on new device)
    const supabaseToken = await acquireSupabaseToken(TEST_EMAIL, TEST_PASSWORD);

    // Step 2: exchange via bridge-token (simulates what ZitBoard auth.js now does)
    const bridgeRes = await page.request.post(`${API_BASE}/auth/bridge-token`, {
      data: {
        accessToken: supabaseToken,
        tenantId: "app",
        role: "admin",
        supabaseUrl: SUPABASE_URL,
        supabaseAnonKey: SUPABASE_ANON_KEY,
      },
      headers: { "Content-Type": "application/json" },
    });

    expect(bridgeRes.ok(), `bridge-token returned ${bridgeRes.status()}`).toBeTruthy();

    const { bridgeToken } = await bridgeRes.json() as { bridgeToken: string };
    expect(bridgeToken).toBeTruthy();

    // Step 3: navigate to callback on fresh device with the bridge_token
    await freshDeviceContext(page);

    await page.goto(
      `${BASE_URL}/auth/callback?bridge_token=${encodeURIComponent(bridgeToken)}&returnTo=%2F`,
      { waitUntil: "domcontentloaded" },
    );

    // Should redirect away from callback within 15s
    await page.waitForURL((url) => !url.pathname.startsWith("/auth/callback"), { timeout: 15_000 });

    // Should NOT show 401 error
    await expect(page.getByText(/refresh failed with 401/i)).toHaveCount(0);
    await expect(page.getByText(/could not finish signing you in/i)).toHaveCount(0);

    // Should be on the dashboard home
    const finalUrl = page.url();
    expect(
      finalUrl.startsWith(BASE_URL),
      `Expected to land on dashboard, got: ${finalUrl}`,
    ).toBeTruthy();
  });
});
