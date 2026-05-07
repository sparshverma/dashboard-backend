# Cross-Device Auth Debug Guide

## What We Added

We've added comprehensive logging at every stage of the cross-device auth flow to help diagnose the issue:

### 1. ZitBoard (Frontend) Logging
**File:** `ZitBoard/assets/js/auth.js`

Look for these console logs in your browser DevTools when logging in:

```
[ZitBoard Auth] redirectToDashboardViaSupabase called
[ZitBoard Auth] Attempting bridge token request
[ZitBoard Auth] Bridge token response { ok: true/false, status: 200/401/etc }
[ZitBoard Auth] Bridge token received { hasToken: true/false }
[ZitBoard Auth] Redirecting to callback { callbackUrl: "..." }
```

**What to check:**
- Is `DASHBOARD_URL` correct? Should be `https://app.zitboard.dev` (or your production URL)
- Is `DASHBOARD_API_BASE` correct? Should be `https://app.zitboard.dev/api`
- Is the bridge token request succeeding (status 200)?
- Is the bridge token present in the response?

### 2. Dashboard Callback Page Logging
**File:** `Dashboard/apps/web/src/app/auth/callback/page.tsx`

Look for these console logs in the Dashboard browser DevTools:

```
[Auth Callback] Starting sign-in flow
[Auth Callback] Step 1: Exchanging bridge token
[Auth Callback] Step 2: Exchange response received { status: 200, ok: true }
[Auth Callback] Step 3: Exchange successful { hasEmail: true, hasTenantId: true }
[Auth Callback] Step 4: Cleaning URL
[Auth Callback] Step 5: URL cleaned, verifying session
[Auth Callback] Step 6: Session verification result { verified: true/false }
[Auth Callback] Step 7: Redirecting to /
```

**OR if it fails:**

```
[Auth Callback] Step 6: Session verification result { verified: false }
[Auth Callback] Session verification returned null - cookies may not be set correctly
```

**What to check:**
- Does Step 2 show status 200? If not, the bridge token exchange failed
- Does Step 3 show hasEmail and hasTenantId as true?
- Does Step 6 show verified: false? This is the problem we're investigating

### 3. Backend API Logging
**File:** Check your Azure Container App logs or `docker logs`

Look for these log entries:

```
[Bridge Exchange] Received token: abc123... from origin: https://www.zitboard.dev
[Bridge Exchange] Setting cookies: domain=.zitboard.dev, secure=true, sameSite=none
[Bridge Exchange] Success: token exchanged for tenant=tenant-xxx, email=user@example.com
[Auth Me] Request received: hasCookies=true, hasAuthHeader=false, origin=https://app.zitboard.dev
[Auth Me] Token resolved: present (eyJhbGci...)
[Auth Me] Token validated successfully for: user@example.com
```

**OR if cookies aren't being received:**

```
[Auth Me] Request received: hasCookies=false, hasAuthHeader=false
[Auth Me] Token resolved: MISSING
[Auth Me] Access token missing. Cookies present: false
```

## Most Likely Root Causes & Fixes

### Cause 1: Cookie Domain Mismatch (Most Likely)

**Symptom:**
- Bridge exchange succeeds (Step 1-3 pass)
- Step 6 fails (session verification returns null)
- Backend logs show `hasCookies=false` for `/auth/me`

**Diagnosis:**
The API is setting cookies, but they're not being sent in subsequent requests because:
1. API and Web are on different domains, OR
2. `SESSION_COOKIE_DOMAIN` is not set correctly

**Check:**
1. What domain is the API running on? (Check Azure Container App URL)
2. What domain is the Dashboard Web running on? (Check Vercel deployment URL)

**Fix:**

**Option A: Same Domain (Recommended)**
Configure both API and Web to be on the same domain using a reverse proxy or API routes:
- Web: `https://app.zitboard.dev`
- API: `https://app.zitboard.dev/api` (via rewrite/proxy)

In `next.config.js` or Vercel config:
```javascript
async rewrites() {
  return [
    {
      source: '/api/:path*',
      destination: 'https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io/api/:path*',
    },
  ];
}
```

Then set `DASHBOARD_API_BASE = 'https://app.zitboard.dev/api'` in ZitBoard.

**Option B: Cross-Domain with Proper Cookie Domain**
If API and Web must be on different domains, set `SESSION_COOKIE_DOMAIN`:

In Azure Container App environment variables:
```
SESSION_COOKIE_DOMAIN=.zitboard.dev
```

This allows cookies to be shared across subdomains (`app.zitboard.dev`, `www.zitboard.dev`, etc.)

### Cause 2: SameSite=None Without HTTPS

**Symptom:**
- Cookies are set but not sent in subsequent requests
- Browser console shows warnings about Secure cookies

**Diagnosis:**
In production, `sameSite: "none"` requires `secure: true`, which requires HTTPS.
If your setup has any HTTP traffic or mixed content, cookies won't work.

**Fix:**
Ensure all traffic is HTTPS:
1. Azure Container App should enforce HTTPS
2. Vercel deployment uses HTTPS by default
3. No HTTP redirects that strip cookies

Check that `NODE_ENV=production` is set in Azure Container App environment variables.

### Cause 3: CORS Not Allowing Credentials

**Symptom:**
- Browser console shows CORS errors
- Requests fail before reaching the backend

**Diagnosis:**
The CORS configuration might not properly allow credentials for your specific origin.

**Fix:**
Check that your origin is in the allowed list in `main.ts`:

```typescript
const defaultOrigins = [
  "https://app.zitboard.dev",
  "https://www.zitboard.dev",  // <-- Add if using www subdomain
  // ... other origins
];
```

### Cause 4: 404 After Reload (Separate Issue)

**Symptom:**
- After getting the "Session verification failed" error
- Reloading the page shows "404 This page could not be found"

**Diagnosis:**
The URL after `window.history.replaceState` should be `/auth/callback?returnTo=/`
If this shows 404, the Next.js route is not properly configured.

**Check:**
1. Does `apps/web/src/app/auth/callback/page.tsx` exist?
2. Is it properly exported as default?
3. Is there a `middleware.ts` that might be intercepting this route?

**Fix:**
Ensure the file exists and is properly structured:

```typescript
// apps/web/src/app/auth/callback/page.tsx
"use client";

export default function AuthCallbackPage() {
  // ... component code
}
```

## Immediate Action Items

### Step 1: Check Current Configuration

Run these checks in your browser DevTools console on the ZitBoard site:

```javascript
// Check what DASHBOARD_URL is set to
console.log('DASHBOARD_URL:', 'https://app.zitboard.dev');

// Check the actual API endpoint being called
console.log('DASHBOARD_API_BASE:', `${DASHBOARD_URL}/api`);
```

### Step 2: Check Azure Container App Environment Variables

In Azure Portal, check your Container App environment variables:

| Variable | Expected Value | Current Value |
|----------|---------------|---------------|
| NODE_ENV | production | ? |
| SESSION_COOKIE_DOMAIN | .zitboard.dev (or leave empty for host-only) | ? |
| FRONTEND_URL | https://app.zitboard.dev,https://www.zitboard.dev | ? |

### Step 3: Run Manual Test with Logging

1. Open ZitBoard in browser with DevTools console open
2. Open Dashboard in another tab with DevTools console open
3. Complete login flow on ZitBoard
4. Capture all console logs from both sites
5. Check Azure logs for backend messages
6. Share logs for diagnosis

## Sample Expected Log Flow (Successful Login)

**ZitBoard Console:**
```
[ZitBoard Auth] redirectToDashboardViaSupabase called { hasAccessToken: true, ... }
[ZitBoard Auth] Attempting bridge token request { endpoint: "https://app.zitboard.dev/api/auth/bridge-token" }
[ZitBoard Auth] Bridge token response { ok: true, status: 200 }
[ZitBoard Auth] Bridge token received { hasToken: true }
[ZitBoard Auth] Redirecting to callback { callbackUrl: "https://app.zitboard.dev/auth/callback?bridge_token=...&returnTo=/" }
```

**Dashboard Console:**
```
[Auth Callback] Starting sign-in flow { hasBridgeToken: true, hasWindowName: false, ... }
[Auth Callback] Step 1: Exchanging bridge token { tokenPrefix: "abc123..." }
[Auth Callback] Step 2: Exchange response received { status: 200, ok: true }
[Auth Callback] Step 3: Exchange successful { hasEmail: true, hasTenantId: true, tenantId: "..." }
[Auth Callback] Step 4: Cleaning URL
[Auth Callback] Step 5: URL cleaned, verifying session
[Auth Callback] Step 6: Session verification result { verified: true, session: {...} }
[Auth Callback] Step 7: Redirecting to /
```

**Backend Logs:**
```
[Bridge Exchange] Received token: abc123... from origin: https://www.zitboard.dev
[Bridge Exchange] Setting cookies: domain=.zitboard.dev, secure=true, sameSite=none
[Bridge Exchange] Success: token exchanged for tenant=..., email=...
[Auth Me] Request received: hasCookies=true, hasAuthHeader=false, origin=https://app.zitboard.dev
[Auth Me] Token resolved: present (eyJhbG...)
[Auth Me] Token validated successfully for: user@example.com
```

## Quick Fixes to Try

### Fix 1: Ensure Same Domain for API and Web

If your API is at `https://api.jollyfield-...azurecontainerapps.io` and Web is at `https://app.zitboard.dev`, the cookies won't work without explicit domain configuration.

**Best solution:** Set up API routes in Next.js so `/api/*` goes to your Azure backend:

In `apps/web/next.config.js`:
```javascript
module.exports = {
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${process.env.API_URL || 'https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io'}/api/:path*`,
      },
    ];
  },
};
```

Then update ZitBoard to use:
```javascript
const DASHBOARD_URL = 'https://app.zitboard.dev';
const DASHBOARD_API_BASE = `${DASHBOARD_URL}/api`; // Same domain!
```

### Fix 2: Set SESSION_COOKIE_DOMAIN

If you must use different domains, set this in Azure Container App:
```
SESSION_COOKIE_DOMAIN=.zitboard.dev
```

This allows cookies to be shared across `app.zitboard.dev`, `www.zitboard.dev`, etc.

### Fix 3: Add Debug Endpoint

For immediate testing, add a temporary debug endpoint to check cookie reception:

In `auth.controller.ts`:
```typescript
@Get("debug-cookies")
debugCookies(@Req() req: Request) {
  return {
    cookies: req.headers.cookie,
    origin: req.headers.origin,
    host: req.headers.host,
  };
}
```

Then test in browser:
1. Complete login flow
2. After error, run: `fetch('/api/auth/debug-cookies', { credentials: 'include' }).then(r => r.json()).then(console.log)`
3. Check if cookies are present
