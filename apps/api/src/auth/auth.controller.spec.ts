import type { Response } from "express";
import { AuthController } from "./auth.controller";
import type { AuthService } from "./auth.service";
import type { TenantRequest } from "../common/tenant-context";

describe("AuthController", () => {
  type AuthServiceMock = Pick<AuthService, "devLogin" | "loginWithSupabaseToken" | "refresh" | "validate" | "getFreshUser">;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSessionCookieDomain = process.env.SESSION_COOKIE_DOMAIN;

  const authMock = {
    devLogin: jest.fn(),
    loginWithSupabaseToken: jest.fn(),
    refresh: jest.fn(),
    validate: jest.fn(),
    getFreshUser: jest.fn(),
  } as unknown as jest.Mocked<AuthServiceMock>;

  const mailMock = {
    sendWelcome: jest.fn().mockResolvedValue(undefined),
    sendLoginNotification: jest.fn().mockResolvedValue(undefined),
    sendLogoutNotification: jest.fn().mockResolvedValue(undefined),
  };

  const controller = new AuthController(authMock as never, mailMock as never);

  function createResponseMock() {
    const headers = new Map<string, string | string[]>();

    const response = {
      getHeader: jest.fn((name: string) => headers.get(name)),
      setHeader: jest.fn((name: string, value: string | string[]) => {
        headers.set(name, value);
        return response;
      }),
      status: jest.fn(() => response),
      json: jest.fn((body) => body),
      redirect: jest.fn((url) => url),
    } as unknown as Response;

    return { response, headers };
  }

  afterEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = originalNodeEnv;
    process.env.SESSION_COOKIE_DOMAIN = originalSessionCookieDomain;
  });

  it("sets session cookies on dev-login", async () => {
    const { response, headers } = createResponseMock();
    (authMock.devLogin as jest.Mock).mockResolvedValue({
      accessToken: "access-token",
      refreshToken: "refresh-token",
      tokenType: "Bearer",
    });

    await controller.devLogin(
      {
        email: "cookie-test@example.com",
        fullName: "Cookie Tester",
        tenantId: "tenant-cookie",
        role: "admin",
      },
      response,
    );

    expect(headers.get("Set-Cookie")).toEqual(
      expect.arrayContaining([
        expect.stringContaining("dashboard_access_token=access-token"),
        expect.stringContaining("access_token=access-token"),
        expect.stringContaining("dashboard_refresh_token=refresh-token"),
        expect.stringContaining("refresh_token=refresh-token"),
      ]),
    );
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("forwards Supabase bridge config and sets cookies on supabase-login", async () => {
    const { response, headers } = createResponseMock();
    (authMock.loginWithSupabaseToken as jest.Mock).mockResolvedValue({
      accessToken: "access-token",
      refreshToken: "refresh-token",
      tokenType: "Bearer",
      email: "bridge@example.com",
      fullName: "Bridge User",
    });

    await controller.supabaseLogin(
      {
        accessToken: "supabase-access-token",
        tenantId: "tenant-bridge",
        role: "admin",
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "public-anon-key",
      },
      response,
    );

    expect(authMock.loginWithSupabaseToken).toHaveBeenCalledWith(
      "supabase-access-token",
      "tenant-bridge",
      "admin",
      {
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "public-anon-key",
      },
    );
    expect(headers.get("Set-Cookie")).toEqual(
      expect.arrayContaining([
        expect.stringContaining("dashboard_access_token=access-token"),
        expect.stringContaining("access_token=access-token"),
        expect.stringContaining("dashboard_refresh_token=refresh-token"),
        expect.stringContaining("refresh_token=refresh-token"),
      ]),
    );
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("uses host-only secure cookies by default in production", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.SESSION_COOKIE_DOMAIN;

    const { response, headers } = createResponseMock();
    (authMock.devLogin as jest.Mock).mockResolvedValue({
      accessToken: "access-token",
      refreshToken: "refresh-token",
      tokenType: "Bearer",
    });

    await controller.devLogin(
      {
        email: "cookie-test@example.com",
        fullName: "Cookie Tester",
        tenantId: "tenant-cookie",
        role: "admin",
      },
      response,
    );

    const cookies = headers.get("Set-Cookie") as string[];
    expect(cookies).toEqual(expect.arrayContaining([expect.stringContaining("Secure"), expect.stringContaining("SameSite=None")]));
    expect(cookies.every((cookie) => !cookie.includes("Domain="))).toBe(true);
  });

  it("applies a configured shared cookie domain in production", async () => {
    process.env.NODE_ENV = "production";
    process.env.SESSION_COOKIE_DOMAIN = ".example.com";

    const { response, headers } = createResponseMock();
    (authMock.devLogin as jest.Mock).mockResolvedValue({
      accessToken: "access-token",
      refreshToken: "refresh-token",
      tokenType: "Bearer",
    });

    await controller.devLogin(
      {
        email: "cookie-test@example.com",
        fullName: "Cookie Tester",
        tenantId: "tenant-cookie",
        role: "admin",
      },
      response,
    );

    const cookies = headers.get("Set-Cookie") as string[];
    expect(cookies).toEqual(expect.arrayContaining([expect.stringContaining("Domain=.example.com")]));
  });

  it("accepts legacy refresh cookie names during refresh", async () => {
    const { response } = createResponseMock();
    const request = {
      headers: {
        cookie: "refresh_token=legacy-refresh-token",
      },
    } as TenantRequest;

    (authMock.refresh as jest.Mock).mockResolvedValue({
      accessToken: "new-access-token",
      refreshToken: "new-refresh-token",
      tokenType: "Bearer",
    });

    await controller.refresh(request as never, response, {});

    expect(authMock.refresh).toHaveBeenCalledWith("legacy-refresh-token");
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("accepts legacy access cookie names for /auth/me", async () => {
    const request = {
      headers: {
        cookie: "access_token=legacy-access-token",
      },
      header: jest.fn(() => undefined),
    } as unknown as TenantRequest;

    (authMock.validate as jest.Mock).mockReturnValue({
      sub: "legacy@example.com",
      email: "legacy@example.com",
      fullName: "Legacy User",
      tenantId: "tenant-legacy",
      role: "admin",
      tokenType: "access",
    });

    (authMock.getFreshUser as jest.Mock).mockResolvedValue({
      fullName: "Legacy User",
      profilePhoto: null,
    });

    const payload = await controller.me(request);

    expect(authMock.validate).toHaveBeenCalledWith("legacy-access-token", "access");
    expect(payload.tenantId).toBe("tenant-legacy");
  });
});
