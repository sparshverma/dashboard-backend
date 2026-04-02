import { Injectable, NestMiddleware } from "@nestjs/common";
import { NextFunction, Response } from "express";
import { TenantRequest } from "./tenant-context";

@Injectable()
export class TenantMiddleware implements NestMiddleware {
  use(req: TenantRequest, _res: Response, next: NextFunction) {
    const headerTenant = req.header("x-tenant-id");
    req.tenantId = headerTenant || "demo-tenant";
    next();
  }
}
