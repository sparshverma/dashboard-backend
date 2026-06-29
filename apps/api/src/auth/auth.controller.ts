import { Body, Controller, Get, Headers, Logger, Param, Post, Query, Req, Res, UnauthorizedException, UseInterceptors, UploadedFile, BadRequestException, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsEmail, IsIn, IsOptional, IsString } from "class-validator";
import { AuthService } from "./auth.service";
import { MailService } from "../common/mail.service";
import { TenantRequest } from "../common/tenant-context";
import { Request, Response } from "express";
import { ACCESS_COOKIE_NAMES, REFRESH_COOKIE_NAMES, resolveAccessToken, resolveRefreshToken } from "./auth-session";
import { FileInterceptor } from "@nestjs/platform-express";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import * as fs from "fs";
import * as path from "path";
import { v4 as uuidv4 } from "uuid";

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

  @IsOptional()
  @IsString()
  supabaseUrl?: string;

  @IsOptional()
  @IsString()
  supabaseAnonKey?: string;
}

class BridgeTokenDto {
  @IsString()
  accessToken!: string;

  @IsString()
  tenantId!: string;

  @IsIn(["owner", "admin", "member"])
  role!: "owner" | "admin" | "member";

  @IsOptional()
  @IsString()
  supabaseUrl?: string;

  @IsOptional()
  @IsString()
  supabaseAnonKey?: string;
}

@Controller("auth")
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly mail: MailService,
  ) {}

  private getSessionCookieDomain() {
    const configuredDomain = process.env.SESSION_COOKIE_DOMAIN?.trim();
    return configuredDomain ? configuredDomain : undefined;
  }

  @Get("public-config")
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  publicConfig() {
    return this.auth.getPublicAuthConfig();
  }

  private serializeCookie(
    name: string,
    value: string,
    options: {
      maxAgeSeconds?: number;
      sameSite: "lax" | "none";
      secure: boolean;
      domain?: string;
      path?: string;
      httpOnly?: boolean;
      expires?: Date;
    },
  ) {
    const parts = [`${name}=${encodeURIComponent(value)}`];

    if (typeof options.maxAgeSeconds === "number") {
      parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`);
    }

    if (options.expires) {
      parts.push(`Expires=${options.expires.toUTCString()}`);
    }

    parts.push(`Path=${options.path || "/"}`);

    if (options.domain) {
      parts.push(`Domain=${options.domain}`);
    }

    if (options.httpOnly !== false) {
      parts.push("HttpOnly");
    }

    if (options.secure) {
      parts.push("Secure");
    }

    parts.push(`SameSite=${options.sameSite === "none" ? "None" : "Lax"}`);

    return parts.join("; ");
  }

  private setHeaderCookies(res: Response, cookies: string[]) {
    const existing = res.getHeader("Set-Cookie");
    const nextCookies = Array.isArray(existing)
      ? [...existing.map((value) => String(value)), ...cookies]
      : existing
        ? [String(existing), ...cookies]
        : cookies;

    res.setHeader("Set-Cookie", nextCookies);
  }

  private setSessionCookies(res: Response, accessToken: string, refreshToken: string) {
    const isProd = process.env.NODE_ENV === "production";
    const sameSite = isProd ? "none" : "lax";
    const cookieDomain = this.getSessionCookieDomain();
    const cookieHeaders = [
      ...ACCESS_COOKIE_NAMES.map((cookieName) =>
        this.serializeCookie(cookieName, accessToken, {
          httpOnly: true,
          sameSite,
          secure: isProd,
          domain: cookieDomain,
          path: "/",
          maxAgeSeconds: 15 * 60,
        }),
      ),
      ...REFRESH_COOKIE_NAMES.map((cookieName) =>
        this.serializeCookie(cookieName, refreshToken, {
          httpOnly: true,
          sameSite,
          secure: isProd,
          domain: cookieDomain,
          path: "/",
          maxAgeSeconds: 7 * 24 * 60 * 60,
        }),
      ),
    ];

    this.setHeaderCookies(res, cookieHeaders);
    this.logger.log(
      `Session cookies issued (accessAliases=${ACCESS_COOKIE_NAMES.length}, refreshAliases=${REFRESH_COOKIE_NAMES.length}, secure=${isProd}, sameSite=${sameSite}, domain=${cookieDomain || "host-only"})`,
    );

    res.setHeader("Cache-Control", "no-store");
  }

  private clearSessionCookies(res: Response) {
    const isProd = process.env.NODE_ENV === "production";
    const sameSite = isProd ? "none" : "lax";
    const cookieDomain = this.getSessionCookieDomain();

    const expiredCookies = [
      ...ACCESS_COOKIE_NAMES.map((cookieName) =>
        this.serializeCookie(cookieName, "", {
          httpOnly: true,
          sameSite,
          secure: isProd,
          domain: cookieDomain,
          path: "/",
          maxAgeSeconds: 0,
          expires: new Date(0),
        }),
      ),
      ...REFRESH_COOKIE_NAMES.map((cookieName) =>
        this.serializeCookie(cookieName, "", {
          httpOnly: true,
          sameSite,
          secure: isProd,
          domain: cookieDomain,
          path: "/",
          maxAgeSeconds: 0,
          expires: new Date(0),
        }),
      ),
    ];

    this.setHeaderCookies(res, expiredCookies);

    res.setHeader("Cache-Control", "no-store");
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
    return res.status(201).json(issued);
  }

  @Post("bridge-token")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async issueBridgeToken(@Body() dto: BridgeTokenDto, @Res() res: Response) {
    const result = await this.auth.issueBridgeToken(dto.accessToken, dto.tenantId, dto.role, {
      supabaseUrl: dto.supabaseUrl,
      supabaseAnonKey: dto.supabaseAnonKey,
    });
    res.setHeader("Cache-Control", "no-store");
    this.logger.log(`Bridge token issued (tenantId=${result.tenantId})`);
    return res.status(201).json(result);
  }

  @Get("exchange-bridge-token/:token")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async exchangeBridgeToken(@Param("token") token: string, @Req() req: Request, @Res() res: Response) {
    this.logger.log(`[Bridge Exchange] Received token: ${token.substring(0, 8)}... from origin: ${req.headers.origin || 'unknown'}`);

    const issued = this.auth.exchangeBridgeToken(token);

    const isProd = process.env.NODE_ENV === "production";
    const cookieDomain = this.getSessionCookieDomain();
    this.logger.log(`[Bridge Exchange] Setting cookies: domain=${cookieDomain || 'host-only'}, secure=${isProd}, sameSite=${isProd ? 'none' : 'lax'}`);

    this.setSessionCookies(res, issued.accessToken, issued.refreshToken);
    this.logger.log(`[Bridge Exchange] Success: token exchanged for tenant=${issued.tenantId}, email=${issued.email}`);

    return res.status(200).json({
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      tokenType: issued.tokenType,
      email: issued.email,
      fullName: issued.fullName,
      tenantId: issued.tenantId,
      role: issued.role,
    });
  }

  @Post("supabase-login")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async supabaseLogin(@Body() dto: SupabaseLoginDto, @Res() res: Response) {
    const issued = await this.auth.loginWithSupabaseToken(dto.accessToken, dto.tenantId, dto.role, {
      supabaseUrl: dto.supabaseUrl,
      supabaseAnonKey: dto.supabaseAnonKey,
    });
    this.setSessionCookies(res, issued.accessToken, issued.refreshToken);
    this.logger.log(`Supabase bridge success (tenantId=${dto.tenantId}, role=${dto.role})`);
    return res.status(201).json(issued);
  }

  @Post("refresh")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async refresh(@Req() req: Request, @Res() res: Response, @Body() dto: RefreshDto) {
    const refreshToken = resolveRefreshToken(req, dto.refreshToken);
    if (!refreshToken) {
      this.logger.warn("Refresh token missing in request body/cookies/authorization header");
      throw new UnauthorizedException("Missing refresh token");
    }

    try {
      const refreshed = await this.auth.refresh(refreshToken);
      this.setSessionCookies(res, refreshed.accessToken, refreshed.refreshToken);
      return res.status(200).json(refreshed);
    } catch (error) {
      this.logger.warn("Refresh token validation/rotation failed");
      throw error;
    }
  }

  @Post("logout")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async logout(@Req() req: Request, @Res() res: Response) {
    const token = resolveAccessToken(req);
    if (token) {
      try {
        const payload = this.auth.validate(token, "access");
        void this.mail.sendLogoutNotification(payload.email, payload.fullName);
      } catch {
        // Token already expired or invalid — proceed with logout regardless
      }
    }
    this.clearSessionCookies(res);
    return res.status(200).json({ ok: true });
  }

  @Get("me")
  async me(@Req() req: TenantRequest, @Headers("authorization") authorization?: string) {
    const cookieHeader = req.headers.cookie;
    const hasCookies = !!cookieHeader;
    const hasAuthHeader = !!authorization;

    this.logger.log(`[Auth Me] Request received: hasCookies=${hasCookies}, hasAuthHeader=${hasAuthHeader}, origin=${req.headers.origin || 'unknown'}`);

    const token = resolveAccessToken(req, authorization);
    this.logger.log(`[Auth Me] Token resolved: ${token ? 'present (' + token.substring(0, 10) + '...)' : 'MISSING'}`);

    if (!token) {
      this.logger.warn(`[Auth Me] Access token missing. Cookies present: ${hasCookies}, Cookie header: ${cookieHeader ? cookieHeader.substring(0, 50) + '...' : 'none'}`);
      throw new UnauthorizedException("Missing access token");
    }

    let payload;
    try {
      payload = this.auth.validate(token, "access");
      this.logger.log(`[Auth Me] Token validated successfully for: ${payload.email}`);
    } catch (error) {
      this.logger.warn(`[Auth Me] Access token validation failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      throw error;
    }

    req.tenantId = payload.tenantId;
    req.user = payload;

    const dbUser = await this.auth.getFreshUser(payload.email);

    return {
      ...payload,
      fullName: dbUser?.fullName || payload.fullName,
      profilePhoto: dbUser?.profilePhoto || null,
    };
  }

  @Post("profile-photo")
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor("file"))
  async uploadProfilePhoto(
    @Req() req: TenantRequest,
    @UploadedFile() file: any,
  ) {
    if (!file) {
      throw new BadRequestException("No file uploaded.");
    }

    // 1. File Size check (5 MB)
    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      throw new BadRequestException("File size exceeds 5MB limit.");
    }

    // 2. Extension Check
    const allowedExts = [".jpg", ".jpeg", ".png"];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowedExts.includes(ext)) {
      throw new BadRequestException("Invalid file extension. Only JPG or PNG allowed.");
    }

    // 3. MIME type check
    const allowedMimeTypes = ["image/jpeg", "image/png", "image/jpg"];
    if (!allowedMimeTypes.includes(file.mimetype)) {
      throw new BadRequestException("Invalid MIME type.");
    }

    // 4. Magic Bytes Validation
    const buffer = file.buffer as Buffer;
    if (!buffer || buffer.length < 8) {
      throw new BadRequestException("Invalid file size or content.");
    }

    // JPEG Magic Bytes: FF D8 FF
    // PNG Magic Bytes: 89 50 4E 47 0D 0A 1A 0A
    const isJpeg = buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF;
    const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47 &&
                  buffer[4] === 0x0D && buffer[5] === 0x0A && buffer[6] === 0x1A && buffer[7] === 0x0A;

    if (!isJpeg && !isPng) {
      throw new BadRequestException("File signatures do not match JPG or PNG image formats.");
    }

    // 5. OWASP Malicious Content / Injection Scan
    const contentString = buffer.toString("utf-8").toLowerCase();
    const maliciousPatterns = [
      "<?php",
      "<script",
      "onload=",
      "onerror=",
      "javascript:",
      "<html",
      "eval(",
      "exec(",
    ];

    for (const pattern of maliciousPatterns) {
      if (contentString.includes(pattern)) {
        throw new BadRequestException("Malicious file content detected.");
      }
    }

    // 6. Safe Local Directory Save
    const uploadDir = path.join(process.cwd(), "storage", "profile-photos");
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const safeFilename = `${uuidv4()}${ext}`;
    const filePath = path.join(uploadDir, safeFilename);

    try {
      fs.writeFileSync(filePath, buffer);
    } catch (writeErr) {
      this.logger.error("Failed to write profile photo to disk", writeErr);
      throw new BadRequestException("Failed to save profile photo.");
    }

    // 7. Update User Record in Database
    const email = req.user?.email || req.user?.sub;
    if (!email) {
      throw new UnauthorizedException("User session not found.");
    }

    const existingUser = await this.auth.getFreshUser(email);
    const oldPhoto = existingUser?.profilePhoto;

    const dbPath = `/uploads/profile-photos/${safeFilename}`;
    await this.auth.updateProfilePhoto(email, dbPath);

    // Clean up old file from disk if it was a local upload
    if (oldPhoto && oldPhoto.startsWith("/uploads/profile-photos/")) {
      try {
        const oldFilename = oldPhoto.replace("/uploads/profile-photos/", "");
        const oldFilePath = path.join(uploadDir, oldFilename);
        if (fs.existsSync(oldFilePath)) {
          fs.unlinkSync(oldFilePath);
        }
      } catch (cleanupErr) {
        this.logger.warn(`Failed to delete old profile photo: ${oldPhoto}`, cleanupErr);
      }
    }

    return { profilePhoto: dbPath };
  }
}
