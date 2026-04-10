import { Body, Controller, Get, Headers, Param, Post, Query, Req, Res, UnauthorizedException } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsEmail, IsIn, IsOptional, IsString } from "class-validator";
import { AuthService } from "./auth.service";
import { TenantRequest } from "../common/tenant-context";
import { Request, Response } from "express";

class DevLoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  fullName!: string;

  @IsString()
  tenantId!: string;

  @IsIn(["owner", "admin", "member"])
  role!: "owner" | "admin" | "member";
}

class RefreshDto {
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

class SupabaseLoginDto {
  @IsString()
  accessToken!: string;

  @IsString()
  tenantId!: string;

  @IsIn(["owner", "admin", "member"])
  role!: "owner" | "admin" | "member";
}

@Controller("auth")
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private setSessionCookies(res: Response, accessToken: string, refreshToken: string) {
    const isProd = process.env.NODE_ENV === "production";
    const sameSite = isProd ? "none" : "lax";
    const cookieDomain = isProd ? ".zitboard.dev" : undefined;
    res.cookie("dashboard_access_token", accessToken, {
      httpOnly: true,
      sameSite,
      secure: isProd,
      domain: cookieDomain,
      path: "/",
      maxAge: 15 * 60 * 1000,
    });
    res.cookie("dashboard_refresh_token", refreshToken, {
      httpOnly: true,
      sameSite,
      secure: isProd,
      domain: cookieDomain,
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  private getCookieValue(req: Request, key: string) {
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

  @Get("oauth/:provider/start")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  oauthStartByProvider(
    @Param("provider") provider: string,
    @Query("tenantId") tenantId = "demo-tenant",
    @Query("role") role: "owner" | "admin" | "member" = "admin",
    @Query("returnTo") returnTo?: string,
    @Res() res?: Response,
  ) {
    const result = this.auth.startOAuth(provider, tenantId, role, returnTo);
    if (res) {
      return res.redirect(result.url);
    }
    return result;
  }

  @Get("oauth/:provider/callback")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async oauthCallbackByProvider(
    @Param("provider") provider: string,
    @Query("code") code: string | undefined,
    @Query("state") state: string | undefined,
    @Res() res: Response,
  ) {
    if (!code || !state) {
      throw new UnauthorizedException("Missing OAuth callback parameters");
    }

    const result = await this.auth.handleOAuthCallback(provider, code, state);
    this.setSessionCookies(res, result.accessToken, result.refreshToken);
    return res.redirect(result.redirectUrl);
  }

  @Get("oauth/google/start")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  oauthStart(
    @Query("tenantId") tenantId = "demo-tenant",
    @Query("role") role: "owner" | "admin" | "member" = "admin",
    @Query("returnTo") returnTo?: string,
    @Res() res?: Response,
  ) {
    const result = this.auth.startGoogleOAuth(tenantId, role, returnTo);
    if (res) {
      return res.redirect(result.url);
    }
    return result;
  }

  @Get("oauth/google/callback")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async oauthCallback(@Query("code") code: string | undefined, @Query("state") state: string | undefined, @Res() res: Response) {
    if (!code || !state) {
      throw new UnauthorizedException("Missing OAuth callback parameters");
    }

    const result = await this.auth.handleGoogleOAuthCallback(code, state);
    this.setSessionCookies(res, result.accessToken, result.refreshToken);
    return res.redirect(result.redirectUrl);
  }

  @Post("dev-login")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async devLogin(@Body() dto: DevLoginDto, @Res() res: Response) {
    const issued = await this.auth.devLogin(dto.email, dto.fullName, dto.tenantId, dto.role);
    this.setSessionCookies(res, issued.accessToken, issued.refreshToken);
    return res.json(issued);
  }

  @Post("supabase-login")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async supabaseLogin(@Body() dto: SupabaseLoginDto, @Res() res: Response) {
    const issued = await this.auth.loginWithSupabaseToken(dto.accessToken, dto.tenantId, dto.role);
    this.setSessionCookies(res, issued.accessToken, issued.refreshToken);
    return res.json(issued);
  }

  @Post("refresh")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async refresh(@Req() req: Request, @Res() res: Response, @Body() dto: RefreshDto) {
    const refreshToken = dto.refreshToken || this.getCookieValue(req, "dashboard_refresh_token");
    if (!refreshToken) {
      throw new UnauthorizedException("Missing refresh token");
    }

    const refreshed = await this.auth.refresh(refreshToken);
    this.setSessionCookies(res, refreshed.accessToken, refreshed.refreshToken);
    return res.json(refreshed);
  }

  @Post("logout")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  logout(@Res() res: Response) {
    const isProd = process.env.NODE_ENV === "production";
    const sameSite = isProd ? "none" : "lax";
    const cookieDomain = isProd ? ".zitboard.dev" : undefined;
    res.clearCookie("dashboard_access_token", { httpOnly: true, sameSite, secure: isProd, domain: cookieDomain, path: "/" });
    res.clearCookie("dashboard_refresh_token", { httpOnly: true, sameSite, secure: isProd, domain: cookieDomain, path: "/" });
    return res.json({ ok: true });
  }

  @Get("me")
  me(@Req() req: TenantRequest, @Headers("authorization") authorization?: string) {
    const token = (authorization || "").replace("Bearer ", "") || this.getCookieValue(req, "dashboard_access_token") || "";
    const payload = this.auth.validate(token, "access");
    req.tenantId = payload.tenantId;
    req.user = payload;
    return payload;
  }
}
