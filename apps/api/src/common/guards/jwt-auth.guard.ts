import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import type { AuthUser } from "../tenant-context";
import { TenantRequest } from "../tenant-context";
import { resolveAccessToken } from "../../auth/auth-session";

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly secret = process.env.JWT_SECRET || "replace_me";

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<TenantRequest>();
    const token = resolveAccessToken(req);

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
