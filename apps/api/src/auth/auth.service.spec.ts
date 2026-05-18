import { UnauthorizedException } from "@nestjs/common";
import axios from "axios";
import { AuthService } from "./auth.service";

describe("AuthService", () => {
  const buildSignupTenantId = (email: string) => {
    let hash = 2166136261;
    const normalizedEmail = String(email || "").trim().toLowerCase();

    for (let index = 0; index < normalizedEmail.length; index += 1) {
      hash ^= normalizedEmail.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }

    return `signup-${(hash >>> 0).toString(36)}`;
  };

  const auditMock = { log: jest.fn().mockResolvedValue(undefined) };
  const mailMock = {
    sendWelcome: jest.fn().mockResolvedValue(undefined),
    sendLoginNotification: jest.fn().mockResolvedValue(undefined),
    sendLogoutNotification: jest.fn().mockResolvedValue(undefined),
  };
  const prismaMock = {
    user: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({ id: "user-1", email: "owner@example.com", fullName: "Owner" }),
    },
    organization: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({ id: "org-1", tenantId: "tenant-a", name: "Owner Workspace" }),
    },
    membership: {
      upsert: jest.fn().mockResolvedValue({ id: "membership-1" }),
    },
    onboardingSession: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
  };
  const service = new AuthService(auditMock as never, prismaMock as never, mailMock as never);

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("issues and validates access token from dev login", async () => {
    const result = await service.devLogin("owner@example.com", "Owner", "tenant-a", "owner");
    expect(result.accessToken).toBeTruthy();
    expect(result.refreshToken).toBeTruthy();

    const payload = service.validate(result.accessToken, "access");
    expect(payload.tenantId).toBe("tenant-a");
    expect(payload.role).toBe("owner");
  });

  it("refreshes access tokens with refresh token", async () => {
    const login = await service.devLogin("admin@example.com", "Admin", "tenant-b", "admin");
    const refreshed = await service.refresh(login.refreshToken);
    const payload = service.validate(refreshed.accessToken, "access");
    expect(payload.email).toBe("admin@example.com");
  });

  it("rejects wrong token type", async () => {
    const login = await service.devLogin("member@example.com", "Member", "tenant-c", "member");
    expect(() => service.validate(login.refreshToken, "access")).toThrow(UnauthorizedException);
  });

  it("requires Supabase bridge configuration when env vars are missing", async () => {
    const prevSupabaseUrl = process.env.SUPABASE_URL;
    const prevSupabaseAnonKey = process.env.SUPABASE_ANON_KEY;
    const prevNextPublicSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevNextPublicSupabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    try {
      const isolatedService = new AuthService(auditMock as never, prismaMock as never, mailMock as never);
      await expect(
        isolatedService.loginWithSupabaseToken("supabase-access-token", "tenant-supabase", "admin"),
      ).rejects.toThrow(
        new UnauthorizedException("Supabase bridge is not configured"),
      );
    } finally {
      process.env.SUPABASE_URL = prevSupabaseUrl;
      process.env.SUPABASE_ANON_KEY = prevSupabaseAnonKey;
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevNextPublicSupabaseUrl;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevNextPublicSupabaseAnonKey;
    }
  });

  it("bridges a Supabase token with caller-supplied bridge config", async () => {
    const axiosSpy = jest.spyOn(axios, "get").mockResolvedValue({
      data: {
        email: "bridge@example.com",
        user_metadata: { full_name: "Bridge User" },
      },
    } as never);

    try {
      const result = await service.loginWithSupabaseToken("supabase-access-token", "tenant-bridge", "admin", {
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "public-anon-key",
      });

      expect(axiosSpy).toHaveBeenCalledWith(
        "https://example.supabase.co/auth/v1/user",
        expect.objectContaining({
          headers: expect.objectContaining({
            authorization: "Bearer supabase-access-token",
            apikey: "public-anon-key",
          }),
        }),
      );
      expect(result.email).toBe("bridge@example.com");
      expect(result.fullName).toBe("Bridge User");
    } finally {
      axiosSpy.mockRestore();
    }
  });

  it("resolves existing signup tenant when login requests the default app tenant", async () => {
    const derivedTenantId = buildSignupTenantId("bridge@example.com");
    const axiosSpy = jest.spyOn(axios, "get").mockResolvedValue({
      data: {
        email: "bridge@example.com",
        user_metadata: { full_name: "Bridge User" },
      },
    } as never);

    prismaMock.user.findUnique.mockResolvedValueOnce(null);
    prismaMock.organization.findUnique.mockResolvedValueOnce(null);
    prismaMock.onboardingSession.findUnique.mockResolvedValueOnce({ tenantId: derivedTenantId });
    prismaMock.organization.upsert.mockResolvedValueOnce({ id: "org-2", tenantId: derivedTenantId, name: "Bridge User Workspace" });
    prismaMock.user.upsert.mockResolvedValueOnce({ id: "user-2", email: "bridge@example.com", fullName: "Bridge User" });

    try {
      const result = await service.loginWithSupabaseToken("supabase-access-token", "app", "admin", {
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "public-anon-key",
      });

      expect(result.tenantId).toBe(derivedTenantId);
      expect(auditMock.log).toHaveBeenCalledWith(expect.objectContaining({ tenantId: derivedTenantId }));
    } finally {
      axiosSpy.mockRestore();
    }
  });

  it("returns UnauthorizedException for invalid Supabase access tokens", async () => {
    const axiosSpy = jest.spyOn(axios, "get").mockRejectedValue({
      isAxiosError: true,
      response: { status: 401 },
    });

    try {
      await expect(
        service.loginWithSupabaseToken("invalid-supabase-token", "tenant-bridge", "admin", {
          supabaseUrl: "https://example.supabase.co",
          supabaseAnonKey: "public-anon-key",
        }),
      ).rejects.toThrow(new UnauthorizedException("Supabase access token is invalid or expired"));
    } finally {
      axiosSpy.mockRestore();
    }
  });

  it("builds Microsoft OAuth start url when configured", () => {
    const prevClientId = process.env.OAUTH_MICROSOFT_CLIENT_ID;
    const prevClientSecret = process.env.OAUTH_MICROSOFT_CLIENT_SECRET;
    const prevCallback = process.env.OAUTH_MICROSOFT_CALLBACK_URL;
    const prevTenant = process.env.OAUTH_MICROSOFT_TENANT_ID;

    process.env.OAUTH_MICROSOFT_CLIENT_ID = "ms-client";
    process.env.OAUTH_MICROSOFT_CLIENT_SECRET = "ms-secret";
    process.env.OAUTH_MICROSOFT_CALLBACK_URL = "http://localhost:4000/api/auth/oauth/microsoft/callback";
    process.env.OAUTH_MICROSOFT_TENANT_ID = "common";

    try {
      const started = service.startOAuth("microsoft", "tenant-ms", "admin", "/dashboard");
      const url = new URL(started.url);

      expect(url.hostname).toBe("login.microsoftonline.com");
      expect(url.searchParams.get("client_id")).toBe("ms-client");
      expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:4000/api/auth/oauth/microsoft/callback");

      const state = url.searchParams.get("state");
      expect(state).toBeTruthy();
      const decodedState = JSON.parse(Buffer.from(state as string, "base64url").toString("utf8")) as {
        provider: string;
        tenantId: string;
        returnTo: string;
      };

      expect(decodedState.provider).toBe("microsoft");
      expect(decodedState.tenantId).toBe("tenant-ms");
      expect(decodedState.returnTo).toBe("/dashboard");
    } finally {
      process.env.OAUTH_MICROSOFT_CLIENT_ID = prevClientId;
      process.env.OAUTH_MICROSOFT_CLIENT_SECRET = prevClientSecret;
      process.env.OAUTH_MICROSOFT_CALLBACK_URL = prevCallback;
      process.env.OAUTH_MICROSOFT_TENANT_ID = prevTenant;
    }
  });

  it("defaults OAuth callbacks to the dashboard /api proxy when an explicit callback is not configured", () => {
    const prevDashboardUrl = process.env.DASHBOARD_URL;
    const prevClientId = process.env.OAUTH_MICROSOFT_CLIENT_ID;
    const prevClientSecret = process.env.OAUTH_MICROSOFT_CLIENT_SECRET;
    const prevCallback = process.env.OAUTH_MICROSOFT_CALLBACK_URL;
    const prevTenant = process.env.OAUTH_MICROSOFT_TENANT_ID;

    process.env.DASHBOARD_URL = "https://app.example.com";
    process.env.OAUTH_MICROSOFT_CLIENT_ID = "ms-client";
    process.env.OAUTH_MICROSOFT_CLIENT_SECRET = "ms-secret";
    delete process.env.OAUTH_MICROSOFT_CALLBACK_URL;
    process.env.OAUTH_MICROSOFT_TENANT_ID = "common";

    try {
      const started = service.startOAuth("microsoft", "tenant-ms", "admin", "/dashboard");
      const url = new URL(started.url);

      expect(url.searchParams.get("redirect_uri")).toBe("https://app.example.com/api/auth/oauth/microsoft/callback");
    } finally {
      process.env.DASHBOARD_URL = prevDashboardUrl;
      process.env.OAUTH_MICROSOFT_CLIENT_ID = prevClientId;
      process.env.OAUTH_MICROSOFT_CLIENT_SECRET = prevClientSecret;
      process.env.OAUTH_MICROSOFT_CALLBACK_URL = prevCallback;
      process.env.OAUTH_MICROSOFT_TENANT_ID = prevTenant;
    }
  });

  it("builds Twitter OAuth start url when configured", () => {
    const prevClientId = process.env.OAUTH_TWITTER_CLIENT_ID;
    const prevClientSecret = process.env.OAUTH_TWITTER_CLIENT_SECRET;
    const prevCallback = process.env.OAUTH_TWITTER_CALLBACK_URL;
    const prevAuthorizeUrl = process.env.OAUTH_TWITTER_AUTHORIZE_URL;
    const prevTokenUrl = process.env.OAUTH_TWITTER_TOKEN_URL;
    const prevUserInfoUrl = process.env.OAUTH_TWITTER_USERINFO_URL;
    const prevScope = process.env.OAUTH_TWITTER_SCOPE;

    process.env.OAUTH_TWITTER_CLIENT_ID = "tw-client";
    process.env.OAUTH_TWITTER_CLIENT_SECRET = "tw-secret";
    process.env.OAUTH_TWITTER_CALLBACK_URL = "http://localhost:4000/api/auth/oauth/twitter/callback";
    process.env.OAUTH_TWITTER_AUTHORIZE_URL = "https://twitter.com/i/oauth2/authorize";
    process.env.OAUTH_TWITTER_TOKEN_URL = "https://api.twitter.com/2/oauth2/token";
    process.env.OAUTH_TWITTER_USERINFO_URL = "https://api.twitter.com/2/users/me?user.fields=id,name,username,email";
    process.env.OAUTH_TWITTER_SCOPE = "tweet.read users.read users.email offline.access";

    try {
      const started = service.startOAuth("twitter", "tenant-tw", "member", "/");
      const url = new URL(started.url);

      expect(url.hostname).toBe("twitter.com");
      expect(url.pathname).toBe("/i/oauth2/authorize");
      expect(url.searchParams.get("client_id")).toBe("tw-client");
      expect(url.searchParams.get("scope")).toContain("users.read");

      const state = url.searchParams.get("state");
      expect(state).toBeTruthy();
      const decodedState = JSON.parse(Buffer.from(state as string, "base64url").toString("utf8")) as {
        provider: string;
        tenantId: string;
      };

      expect(decodedState.provider).toBe("twitter");
      expect(decodedState.tenantId).toBe("tenant-tw");
    } finally {
      process.env.OAUTH_TWITTER_CLIENT_ID = prevClientId;
      process.env.OAUTH_TWITTER_CLIENT_SECRET = prevClientSecret;
      process.env.OAUTH_TWITTER_CALLBACK_URL = prevCallback;
      process.env.OAUTH_TWITTER_AUTHORIZE_URL = prevAuthorizeUrl;
      process.env.OAUTH_TWITTER_TOKEN_URL = prevTokenUrl;
      process.env.OAUTH_TWITTER_USERINFO_URL = prevUserInfoUrl;
      process.env.OAUTH_TWITTER_SCOPE = prevScope;
    }
  });
});
