import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import type { AuthUser } from "../tenant-context";
import { TenantRequest } from "../tenant-context";

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly secret = process.env.JWT_SECRET || "replace_me";

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<TenantRequest>();
    const authorization = req.header("authorization") || "";
    const token = authorization.replace("Bearer ", "").trim();

    if (!token) {
      throw new UnauthorizedException("Missing bearer token");
    }

    try {
      const payload = jwt.verify(token, this.secret) as AuthUser;
      if (payload.tokenType !== "access") {
        throw new UnauthorizedException("Invalid access token");
      }
      req.user = payload;
      req.tenantId = payload.tenantId;
      return true;
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }
  }
}
