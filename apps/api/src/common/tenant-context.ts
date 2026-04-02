import type { Request } from "express";

export type UserRole = "owner" | "admin" | "member";

export type AuthUser = {
  sub: string;
  email: string;
  fullName: string;
  tenantId: string;
  role: UserRole;
  tokenType: "access" | "refresh";
  iat?: number;
  exp?: number;
};

export type TenantRequest = Request & {
  tenantId: string;
  user?: AuthUser;
  rawBody?: Buffer;
};
