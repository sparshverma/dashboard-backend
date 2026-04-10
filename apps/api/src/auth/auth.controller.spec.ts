import type { Response } from "express";
import { AuthController } from "./auth.controller";
import type { AuthService } from "./auth.service";

describe("AuthController", () => {
  type AuthServiceMock = Pick<AuthService, "devLogin" | "loginWithSupabaseToken" | "refresh" | "validate">;

  const authMock = {
    devLogin: jest.fn(),
    loginWithSupabaseToken: jest.fn(),
    refresh: jest.fn(),
    validate: jest.fn(),
  } as unknown as jest.Mocked<AuthServiceMock>;

  const controller = new AuthController(authMock as unknown as AuthService);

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
        expect.stringContaining("dashboard_refresh_token=refresh-token"),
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
        expect.stringContaining("dashboard_refresh_token=refresh-token"),
      ]),
    );
    expect(response.status).toHaveBeenCalledWith(201);
  });
});