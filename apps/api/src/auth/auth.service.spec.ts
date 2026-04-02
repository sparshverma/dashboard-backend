import { UnauthorizedException } from "@nestjs/common";
import { AuthService } from "./auth.service";

describe("AuthService", () => {
  const auditMock = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new AuthService(auditMock as never);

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
});
