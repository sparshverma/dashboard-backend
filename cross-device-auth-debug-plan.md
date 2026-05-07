# Cross-Device Auth Debug & Fix Implementation Plan

## Problem Summary

**Primary Error:** "Session verification failed after bridge token exchange"
**Secondary Error (after reload):** "404 This page could not be found"

## Root Cause Analysis

### Issue 1: Cookie Not Being Sent in Subsequent Request

**Evidence:**
- Bridge token exchange succeeds (HTTP 200)
- Cookies are set by backend (`setSessionCookies` with HttpOnly)
- But `/auth/me` returns 401, indicating cookies aren't being received/validated

**Possible Causes:**

1. **SameSite=None + Secure Cookie Issue**
   - Production cookies use `sameSite: "none"` and `secure: true`
   - For `sameSite: "none"` to work, the connection MUST be HTTPS
   - If there's any HTTP intermediate or mixed content, cookies won't be stored

2. **Cookie Domain Mismatch**
   - If `SESSION_COOKIE_DOMAIN` is not configured, cookies are host-only
   - If API is on `api.jollyfield-...azurecontainerapps.io` but callback is on `app.zitboard.dev`, cookies won't be shared
   - **Need to verify:** Are API and Web on the same domain in production?

3. **CORS Credentials Issue**
   - CORS is configured with `credentials: true`
   - But the `Access-Control-Allow-Credentials` header must be present in the response
   - NestJS CORS config should handle this, but needs verification

4. **Missing Await in Controller**
   - `exchangeBridgeToken` in controller is synchronous
   - If the token lookup/deletion has any async behavior, cookies might not be set before response

### Issue 2: 404 After Reload

**Evidence:**
- After URL cleanup (`bridge_token` removed), reload causes 404
- URL is `/auth/callback?returnTo=/`

**Possible Causes:**

1. **Middleware Interception**
   - If there's auth middleware checking `/auth/callback`, it might redirect to login
   - But the error says "404" not redirect, suggesting the route doesn't exist

2. **Next.js Route Configuration**
   - The `page.tsx` might not be properly exported as default
   - Or there's a conflicting route configuration

3. **URL Construction Bug**
   - After `window.history.replaceState`, the URL might be malformed
   - Check if `cleanUrl.toString()` produces a valid path

## Diagnostic Steps Required

### Step 1: Add Comprehensive Logging

**Location:** `apps/web/src/app/auth/callback/page.tsx`

Add `console.log` at each stage:
1. Before bridge token exchange (log token presence, URL)
2. After exchange success (log response status, headers if visible)
3. After cookie would be set (we can't see HttpOnly, but can infer from next request)
4. Before `ensureSessionProfile` call
5. After `ensureSessionProfile` result (success or failure)

**Location:** `apps/api/src/auth/auth.controller.ts` → `exchangeBridgeToken`

Add logging:
1. Log when bridge token is received
2. Log cookie settings (domain, secure, sameSite) being applied
3. Log the Set-Cookie headers being sent

**Location:** `apps/api/src/auth/auth.controller.ts` → `me` endpoint

Add logging:
1. Log all cookies received in request
2. Log the resolved access token (partial, masked)
3. Log validation result

### Step 2: Check Production Configuration

**Environment Variables to Verify:**
- `NODE_ENV` - Must be `"production"` for proper cookie settings
- `SESSION_COOKIE_DOMAIN` - Should be set to `.zitboard.dev` for cross-subdomain
- `FRONTEND_URL` - Should match the actual dashboard URL
- API deployment URL vs Web deployment URL - Are they same origin?

### Step 3: Test Cookie Behavior

**Browser DevTools Tests:**
1. Open Network tab, preserve log
2. Complete login flow
3. Check the `exchange-bridge-token` response headers for `Set-Cookie`
4. Check if cookies appear in Application → Cookies tab
5. Check the subsequent `/auth/me` request headers for `Cookie`

## Implementation Plan

### Phase 1: Add Debugging (Immediate)

**Files to modify:**
1. `apps/web/src/app/auth/callback/page.tsx` - Add detailed logging
2. `apps/api/src/auth/auth.controller.ts` - Add cookie logging to exchange and me endpoints

### Phase 2: Fix Cookie Configuration (Based on findings)

**If domain mismatch found:**
- Set `SESSION_COOKIE_DOMAIN=.zitboard.dev` in production
- Or configure API and Web to be on same domain via reverse proxy

**If HTTPS/Secure issue found:**
- Ensure all traffic is HTTPS in production
- Check for any HTTP redirects that might strip cookies

**If CORS issue found:**
- Verify `Access-Control-Allow-Credentials: true` header is sent
- Ensure `Access-Control-Allow-Origin` is not `*` when credentials are used

### Phase 3: Fix 404 Issue (Separate but related)

**Investigate Next.js routing:**
1. Check if `app/auth/callback/page.tsx` exists and exports default component
2. Check for middleware (`middleware.ts`) that might intercept auth routes
3. Test direct navigation to `/auth/callback` without parameters

### Phase 4: Improve Error Handling

**Current behavior:**
- Generic error message: "Session verification failed after bridge token exchange"

**Improved behavior:**
- Distinguish between:
  - Bridge token expired/invalid (user needs to restart login)
  - Cookie not set (configuration issue)
  - Session verification failed (token valid but user not found)
- Add retry mechanism for transient failures
- Provide clearer user guidance

## Code Changes Required

### 1. Add Logging to Callback Page

```typescript
// In page.tsx, add before each significant operation:
console.log("[Auth Callback] Step X: Description", { context });
```

### 2. Add Logging to Exchange Endpoint

```typescript
// In auth.controller.ts exchangeBridgeToken method:
this.logger.log(`Exchange attempt: token=${token.substring(0, 8)}...`);
this.logger.log(`Cookie config: domain=${cookieDomain}, secure=${isProd}, sameSite=${sameSite}`);
```

### 3. Add Logging to /auth/me

```typescript
// In auth.controller.ts me method:
const cookies = req.headers.cookie;
this.logger.log(`/auth/me received cookies: ${cookies ? 'present' : 'missing'}`);
this.logger.log(`Resolved token: ${token ? token.substring(0, 10) + '...' : 'none'}`);
```

### 4. Potential Fix: Ensure Async/Await in Controller

The `exchangeBridgeToken` controller method should be async to ensure proper error handling:

```typescript
@Get("exchange-bridge-token/:token")
async exchangeBridgeToken(@Param("token") token: string, @Res() res: Response) {
  const issued = this.auth.exchangeBridgeToken(token);
  // ... rest of code
}
```

## Testing Strategy

### Local Testing
1. Set `NODE_ENV=production` locally (with proper HTTPS setup)
2. Test with different cookie configurations
3. Use ngrok or similar to test HTTPS locally

### Production Testing
1. Deploy to staging with debug logging enabled
2. Monitor logs during login flow
3. Check browser DevTools for cookie behavior
4. Verify CORS headers in responses

## Success Criteria

- [ ] Bridge token exchange succeeds AND session is verified on first attempt
- [ ] Reloading `/auth/callback?returnTo=/` does not produce 404
- [ ] Session persists across page reloads
- [ ] Cross-device login works (start on mobile, complete on desktop)

## Notes

- The 404 on reload suggests the route might not be properly configured in Next.js
- The session verification failure suggests cookie/configuration issue, not code logic
- Both issues need to be fixed for production-ready cross-device auth
