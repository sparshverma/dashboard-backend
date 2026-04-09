import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import type { AuthUser } from "../tenant-context";
import { TenantRequest } from "../tenant-context";

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly secret = process.env.JWT_SECRET || "replace_me";

  private getCookieValue(req: TenantRequest, key: string) {
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader) {
      return undefined;
    }

    const pair = cookieHeader
      .split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith(`${key}=`));

    if (!pair) {
      return undefined;
    }

    return decodeURIComponent(pair.slice(key.length + 1));
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<TenantRequest>();
    const authorization = req.header("authorization") || "";
    const token = (authorization.replace("Bearer ", "").trim() || this.getCookieValue(req, "dashboard_access_token") || "").trim();

    if (!token) {
      throw new UnauthorizedException("Missing bearer token or auth cookie");
    }

    let payload: AuthUser;

    try {
      payload = jwt.verify(token, this.secret) as AuthUser;
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }

    if (payload.tokenType !== "access") {
      throw new UnauthorizedException("Invalid access token");
    }

    const headerTenant = req.header("x-tenant-id")?.trim();
    if (headerTenant && headerTenant !== payload.tenantId) {
      throw new ForbiddenException("Tenant mismatch for authenticated request");
    }

    req.user = payload;
    req.tenantId = payload.tenantId;
    return true;
  }
}
