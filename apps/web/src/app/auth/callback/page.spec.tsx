import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AuthCallbackPage from "./page";

const { ensureSessionProfileMock, rememberIssuedSessionMock, getSessionMock, exchangeCodeMock } = vi.hoisted(() => ({
  ensureSessionProfileMock: vi.fn(),
  rememberIssuedSessionMock: vi.fn(),
  getSessionMock: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
  exchangeCodeMock: vi.fn(),
}));

vi.mock("../../../lib/auth", () => ({
  API_BASE: "/api",
  ensureSessionProfile: ensureSessionProfileMock,
  rememberIssuedSession: rememberIssuedSessionMock,
}));

vi.mock("../../../lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: getSessionMock,
      exchangeCodeForSession: exchangeCodeMock,
    },
  },
}));

describe("AuthCallbackPage", () => {
  const originalLocation = window.location;
  const replaceMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.name = "";

    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        search: "",
        replace: replaceMock,
      },
    });
  });

  it("bridges a Supabase callback payload and redirects after verifying the session", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        accessToken: "issued-access",
        refreshToken: "issued-refresh",
        email: "bridge@example.com",
      }),
    } as Response);
    ensureSessionProfileMock.mockResolvedValueOnce({
      tenantId: "tenant-signup",
      email: "bridge@example.com",
    });

    window.name = JSON.stringify({
      supabaseAccessToken: "supabase-token",
      tenantId: "tenant-signup",
      role: "admin",
      returnTo: "/onboarding",
    });

    render(<AuthCallbackPage />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/supabase-login",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
        }),
      );
    });

    expect(rememberIssuedSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        accessToken: "issued-access",
        refreshToken: "issued-refresh",
      }),
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/onboarding");
    });

    expect(window.name).toBe("");
    expect(window.localStorage.getItem("zitboard_signup_tenant_map")).toContain("tenant-signup");
  });

  it("shows an explicit error when bridge login succeeds but session verification still fails", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        accessToken: "issued-access",
        refreshToken: "issued-refresh",
        email: "bridge@example.com",
      }),
    } as Response);
    ensureSessionProfileMock.mockResolvedValue(null);

    window.name = JSON.stringify({
      supabaseAccessToken: "supabase-token",
      tenantId: "tenant-signup",
      role: "admin",
      returnTo: "/onboarding",
    });

    render(<AuthCallbackPage />);

    await waitFor(() => {
      expect(screen.getByText("We could not finish signing you in")).toBeInTheDocument();
    });

    expect(screen.getByText("Session verification failed after Supabase bridge login")).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("exchanges a bridge_token URL param, stores session + tenant map, and redirects to returnTo", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        accessToken: "access-token-value",
        refreshToken: "refresh-token-value",
        tokenType: "Bearer",
        email: "cross-device@example.com",
        tenantId: "tenant-cross",
        role: "admin",
      }),
    } as Response);
    ensureSessionProfileMock.mockResolvedValueOnce({
      tenantId: "tenant-cross",
      email: "cross-device@example.com",
    });

    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        search: "?bridge_token=abc123token&returnTo=%2Fdashboard",
        href: "https://app.example.com/auth/callback?bridge_token=abc123token&returnTo=%2Fdashboard",
        replace: replaceMock,
      },
    });

    render(<AuthCallbackPage />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/exchange-bridge-token/abc123token",
        expect.objectContaining({
          method: "GET",
          credentials: "include",
        }),
      );
    });

    await waitFor(() => {
      expect(rememberIssuedSessionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          accessToken: "access-token-value",
          refreshToken: "refresh-token-value",
        }),
      );
    });

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/dashboard");
    });

    expect(window.localStorage.getItem("zitboard_signup_tenant_map")).toContain("tenant-cross");
  });

  it("uses refresh fallback when no bridge payload exists but the session can be restored", async () => {
    const fetchMock = vi.mocked(fetch);
    ensureSessionProfileMock
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        tenantId: "tenant-signup",
        email: "bridge@example.com",
      });

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        accessToken: "refreshed-access",
        refreshToken: "refreshed-refresh",
      }),
    } as Response);

    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        search: "?returnTo=%2Fonboarding",
        replace: replaceMock,
      },
    });

    render(<AuthCallbackPage />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/refresh",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
        }),
      );
    });

    expect(rememberIssuedSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        accessToken: "refreshed-access",
        refreshToken: "refreshed-refresh",
      }),
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/onboarding");
    });
  });
});
