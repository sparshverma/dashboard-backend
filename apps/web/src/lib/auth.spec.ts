import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { authHeaders, clearSessionCache, ensureSessionProfile, fetchWithAuth, rememberIssuedSession } from "./auth";

describe("auth", () => {
  beforeEach(() => {
    clearSessionCache();
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    clearSessionCache();
    vi.unstubAllGlobals();
  });

  it("returns tenant header even without token", () => {
    const headers = authHeaders("tenant-demo");
    expect(headers["x-tenant-id"]).toBe("tenant-demo");
  });

  it("includes bearer authorization when an issued session is stored", () => {
    rememberIssuedSession({ accessToken: "access-token", refreshToken: "refresh-token" });

    const headers = authHeaders("tenant-demo");

    expect(headers["x-tenant-id"]).toBe("tenant-demo");
    expect(headers.Authorization).toBe("Bearer access-token");
  });

  it("uses stored bearer token when verifying the session profile", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ tenantId: "tenant-demo", email: "owner@example.com", tokenType: "access" }),
    } as Response);

    rememberIssuedSession({ accessToken: "access-token", refreshToken: "refresh-token" });

    const profile = await ensureSessionProfile(true);

    expect(profile?.tenantId).toBe("tenant-demo");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://127.0.0.1:4000/api/auth/me");

    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        credentials: "include",
      }),
    );
    expect(headers.get("Authorization")).toBe("Bearer access-token");
  });

  it("refreshes with the stored refresh token and retries the original request", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({}),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          accessToken: "new-access-token",
          refreshToken: "new-refresh-token",
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      } as Response);

    rememberIssuedSession({ accessToken: "access-token", refreshToken: "refresh-token" });

    const response = await fetchWithAuth("/api/tasks", {}, "tenant-demo");

    expect(response.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("http://127.0.0.1:4000/api/auth/refresh");

    const refreshInit = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(refreshInit.body).toBe(JSON.stringify({ refreshToken: "refresh-token" }));

    const retryHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Headers;
    expect(retryHeaders.get("Authorization")).toBe("Bearer new-access-token");
    expect(retryHeaders.get("x-tenant-id")).toBe("tenant-demo");
  });
});
