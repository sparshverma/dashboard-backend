import { Injectable, UnauthorizedException } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import type { SignOptions } from "jsonwebtoken";
import { randomBytes } from "crypto";
import { google } from "googleapis";
import axios from "axios";
import { AuditService } from "../audit/audit.service";
import { AuthUser, UserRole } from "../common/tenant-context";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../common/mail.service";

export type OAuthProvider = "google" | "microsoft" | "twitter" | "auth0" | "clerk";

type OAuthUserProfile = {
  email: string;
  fullName: string;
};

type OAuthProviderConfig = {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  authorizeUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
};

type OAuthCallbackResult = {
  redirectUrl: string;
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
};

type SupabaseBridgeConfig = {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
};

const DEFAULT_TENANT_ID = "app";

function normalizeOrigin(rawValue: string) {
  return rawValue.replace(/\/+$/, "");
}

function normalizeApiBase(rawValue: string) {
  const normalized = normalizeOrigin(rawValue);
  return normalized.endsWith("/api") ? normalized : `${normalized}/api`;
}

const BRIDGE_TOKEN_TTL_MS = 60_000;

type BridgeTokenEntry = {
  accessToken: string;
  refreshToken: string;
  email: string;
  fullName: string;
  tenantId: string;
  role: UserRole;
  expiresAt: number;
};

@Injectable()
export class AuthService {
  private readonly bridgeTokenStore = new Map<string, BridgeTokenEntry>();
  private readonly secret = process.env.JWT_SECRET || "replace_me";
  private readonly publicSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  private readonly publicSupabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  private readonly supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  private readonly supabaseKey =
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";

  constructor(
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  private isProduction() {
    return process.env.NODE_ENV === "production";
  }

  private resolveConfiguredUrl(...values: Array<string | undefined>) {
    for (const value of values) {
      const trimmed = String(value || "").trim();
      if (trimmed) {
        return trimmed;
      }
    }

    return null;
  }

  private getDashboardUrl() {
    const configuredUrl = this.resolveConfiguredUrl(
      process.env.DASHBOARD_URL,
      process.env.FRONTEND_URL,
      process.env.APP_URL,
      process.env.NEXT_PUBLIC_APP_URL,
    );

    if (configuredUrl) {
      return normalizeOrigin(configuredUrl);
    }

    if (!this.isProduction()) {
      return "http://localhost:3000";
    }

    throw new Error("DASHBOARD_URL or FRONTEND_URL must be configured in production.");
  }

  private getCallbackApiBase() {
    const configuredUrl = this.resolveConfiguredUrl(process.env.AUTH_CALLBACK_API_BASE);
    if (configuredUrl) {
      return normalizeApiBase(configuredUrl);
    }

    return `${this.getDashboardUrl()}/api`;
  }

  getPublicAuthConfig() {
    return {
      supabaseUrl: this.publicSupabaseUrl,
      supabaseAnonKey: this.publicSupabaseAnonKey,
      configured: !!(this.publicSupabaseUrl && this.publicSupabaseAnonKey),
    };
  }

  private providerFromValue(provider: string): OAuthProvider {
    if (provider === "google" || provider === "microsoft" || provider === "twitter" || provider === "auth0" || provider === "clerk") {
      return provider;
    }
    throw new UnauthorizedException(`Unsupported OAuth provider: ${provider}`);
  }

  private oauthClient() {
    const clientId = process.env.OAUTH_GOOGLE_CLIENT_ID;
    const clientSecret = process.env.OAUTH_GOOGLE_CLIENT_SECRET;
    const callbackUrl = process.env.OAUTH_GOOGLE_CALLBACK_URL || `${this.getCallbackApiBase()}/auth/oauth/google/callback`;

    if (!clientId || !clientSecret) {
      throw new UnauthorizedException("Google OAuth is not configured");
    }

    return new google.auth.OAuth2(clientId, clientSecret, callbackUrl);
  }

  private signToken(payload: Omit<AuthUser, "iat" | "exp">, expiresIn: string) {
    const options: SignOptions = { expiresIn: expiresIn as SignOptions["expiresIn"] };
    return jwt.sign(payload, this.secret, options);
  }

  private issueTokens(email: string, fullName: string, tenantId: string, role: UserRole) {
    const accessToken = this.signToken(
      { sub: email, email, fullName, tenantId, role, tokenType: "access" },
      "15m",
    );
    const refreshToken = this.signToken(
      { sub: email, email, fullName, tenantId, role, tokenType: "refresh" },
      "7d",
    );
    return { accessToken, refreshToken, tokenType: "Bearer" as const };
  }

  private parseState(state: string) {
    try {
      return JSON.parse(Buffer.from(state, "base64url").toString("utf8")) as {
        tenantId: string;
        role: UserRole;
        returnTo: string;
        provider?: OAuthProvider;
      };
    } catch {
      throw new UnauthorizedException("Invalid OAuth state");
    }
  }

  private providerConfig(provider: OAuthProvider) {
    if (provider === "google") {
      return {
        clientId: process.env.OAUTH_GOOGLE_CLIENT_ID,
        clientSecret: process.env.OAUTH_GOOGLE_CLIENT_SECRET,
        callbackUrl: process.env.OAUTH_GOOGLE_CALLBACK_URL || `${this.getCallbackApiBase()}/auth/oauth/google/callback`,
        authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token",
        userInfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
      };
    }

    if (provider === "microsoft") {
      const tenant = process.env.OAUTH_MICROSOFT_TENANT_ID || "common";
      const base = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`;
      return {
        clientId: process.env.OAUTH_MICROSOFT_CLIENT_ID,
        clientSecret: process.env.OAUTH_MICROSOFT_CLIENT_SECRET,
        callbackUrl: process.env.OAUTH_MICROSOFT_CALLBACK_URL || `${this.getCallbackApiBase()}/auth/oauth/microsoft/callback`,
        authorizeUrl: `${base}/authorize`,
        tokenUrl: `${base}/token`,
        userInfoUrl: "https://graph.microsoft.com/oidc/userinfo",
      };
    }

    if (provider === "twitter") {
      return {
        clientId: process.env.OAUTH_TWITTER_CLIENT_ID,
        clientSecret: process.env.OAUTH_TWITTER_CLIENT_SECRET,
        callbackUrl: process.env.OAUTH_TWITTER_CALLBACK_URL || `${this.getCallbackApiBase()}/auth/oauth/twitter/callback`,
        authorizeUrl: process.env.OAUTH_TWITTER_AUTHORIZE_URL || "https://twitter.com/i/oauth2/authorize",
        tokenUrl: process.env.OAUTH_TWITTER_TOKEN_URL || "https://api.twitter.com/2/oauth2/token",
        userInfoUrl:
          process.env.OAUTH_TWITTER_USERINFO_URL ||
          "https://api.twitter.com/2/users/me?user.fields=id,name,username,email",
      };
    }

    if (provider === "auth0") {
      const domain = process.env.OAUTH_AUTH0_DOMAIN;
      return {
        clientId: process.env.OAUTH_AUTH0_CLIENT_ID,
        clientSecret: process.env.OAUTH_AUTH0_CLIENT_SECRET,
        callbackUrl: process.env.OAUTH_AUTH0_CALLBACK_URL || `${this.getCallbackApiBase()}/auth/oauth/auth0/callback`,
        authorizeUrl: domain ? `https://${domain}/authorize` : undefined,
        tokenUrl: domain ? `https://${domain}/oauth/token` : undefined,
        userInfoUrl: domain ? `https://${domain}/userinfo` : undefined,
      };
    }

    return {
      clientId: process.env.OAUTH_CLERK_CLIENT_ID,
      clientSecret: process.env.OAUTH_CLERK_CLIENT_SECRET,
      callbackUrl: process.env.OAUTH_CLERK_CALLBACK_URL || `${this.getCallbackApiBase()}/auth/oauth/clerk/callback`,
      authorizeUrl: process.env.OAUTH_CLERK_AUTHORIZE_URL,
      tokenUrl: process.env.OAUTH_CLERK_TOKEN_URL,
      userInfoUrl: process.env.OAUTH_CLERK_USERINFO_URL,
    };
  }

  private ensureProviderConfig(provider: OAuthProvider): OAuthProviderConfig {
    const config = this.providerConfig(provider);
    if (!config.clientId || !config.clientSecret || !config.callbackUrl || !config.authorizeUrl || !config.tokenUrl || !config.userInfoUrl) {
      throw new UnauthorizedException(`${provider} OAuth is not configured`);
    }
    return {
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      callbackUrl: config.callbackUrl,
      authorizeUrl: config.authorizeUrl,
      tokenUrl: config.tokenUrl,
      userInfoUrl: config.userInfoUrl,
    } as OAuthProviderConfig;
  }

  private async exchangeCodeForProfile(provider: OAuthProvider, code: string): Promise<OAuthUserProfile> {
    if (provider === "google") {
      const client = this.oauthClient();
      const { tokens } = await client.getToken(code);
      client.setCredentials(tokens);

      const oauth2 = google.oauth2({ version: "v2", auth: client });
      const profile = await oauth2.userinfo.get();
      const email = profile.data.email;
      const fullName = profile.data.name || "Unknown User";

      if (!email) {
        throw new UnauthorizedException("OAuth profile is missing email");
      }

      return { email, fullName };
    }

    const config = this.ensureProviderConfig(provider);
    const tokenRes = await axios.post(
      config.tokenUrl,
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.callbackUrl,
        code,
      }).toString(),
      {
        headers: { "content-type": "application/x-www-form-urlencoded" },
      },
    );

    const accessToken = tokenRes.data?.access_token as string | undefined;
    if (!accessToken) {
      throw new UnauthorizedException(`${provider} token exchange failed`);
    }

    const profileRes = await axios.get(config.userInfoUrl, {
      headers: { authorization: `Bearer ${accessToken}` },
    });

    const providerData = (profileRes.data?.data || profileRes.data) as Record<string, unknown>;
    let email = (providerData?.email || profileRes.data?.email || providerData?.upn || profileRes.data?.upn) as
      | string
      | undefined;
    const twitterUsername = providerData?.username as string | undefined;
    const twitterId = providerData?.id as string | undefined;
    const fullName =
      (providerData?.name ||
        profileRes.data?.name ||
        providerData?.preferred_username ||
        profileRes.data?.preferred_username ||
        providerData?.nickname ||
        profileRes.data?.nickname ||
        twitterUsername ||
        "Unknown User") as string;

    if (!email && provider === "twitter" && (twitterUsername || twitterId)) {
      email = `twitter-${twitterId || twitterUsername}@users.zitboard.local`;
    }

    if (!email) {
      throw new UnauthorizedException("OAuth profile is missing email");
    }

    return { email, fullName };
  }

  private async issueOAuthLogin(provider: OAuthProvider, code: string, state: string): Promise<OAuthCallbackResult> {
    const parsed = this.parseState(state);
    if (parsed.provider && parsed.provider !== provider) {
      throw new UnauthorizedException("OAuth provider/state mismatch");
    }

    const profile = await this.exchangeCodeForProfile(provider, code);
    const resolvedTenantId = await this.resolveTenantIdForSupabaseLogin(profile.email, parsed.tenantId);
    await this.ensureTenantMembership(profile.email, profile.fullName, resolvedTenantId, parsed.role || "member");
    const issued = this.issueTokens(profile.email, profile.fullName, resolvedTenantId, parsed.role || "member");

    await this.audit.log({
      tenantId: resolvedTenantId,
      actorEmail: profile.email,
      action: "auth.oauth.login",
      resource: "auth",
      outcome: "success",
      details: `${provider} OAuth login success`,
    });

    const redirectUrl = new URL(`${this.getDashboardUrl()}/auth/callback`);
    const bridgeToken = randomBytes(32).toString("hex");
    this.bridgeTokenStore.set(bridgeToken, {
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      email: profile.email,
      fullName: profile.fullName,
      tenantId: resolvedTenantId,
      role: parsed.role || "member",
      expiresAt: Date.now() + BRIDGE_TOKEN_TTL_MS,
    });
    this.purgeStaleBridgeTokens();

    redirectUrl.searchParams.set("bridge_token", bridgeToken);
    redirectUrl.searchParams.set("apiBase", this.getCallbackApiBase());
    redirectUrl.searchParams.set("returnTo", parsed.returnTo || "/");

    return {
      redirectUrl: redirectUrl.toString(),
      ...issued,
    };
  }

  private async getSupabaseUser(accessToken: string, bridgeConfig?: SupabaseBridgeConfig): Promise<OAuthUserProfile> {
    const supabaseUrl = bridgeConfig?.supabaseUrl?.trim() || this.supabaseUrl;
    const supabaseKey = bridgeConfig?.supabaseAnonKey?.trim() || this.supabaseKey;

    if (!supabaseUrl || !supabaseKey) {
      console.error("[AuthService] Supabase bridge not configured:", {
        hasUrl: !!supabaseUrl,
        hasKey: !!supabaseKey,
        envUrl: !!process.env.SUPABASE_URL,
        envKey: !!process.env.SUPABASE_KEY,
        envAnonKey: !!process.env.SUPABASE_ANON_KEY,
      });
      throw new UnauthorizedException("Supabase bridge is not configured");
    }

    const cleanBase = supabaseUrl.replace(/\/+$/, "");
    let response;

    try {
      response = await axios.get(`${cleanBase}/auth/v1/user`, {
        headers: {
          authorization: `Bearer ${accessToken}`,
          apikey: supabaseKey,
        },
      });
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 401 || status === 403) {
          throw new UnauthorizedException("Supabase access token is invalid or expired");
        }
      }

      throw error;
    }

    const email = response.data?.email as string | undefined;
    const fullName = (response.data?.user_metadata?.full_name || response.data?.email || "Unknown User") as string;

    if (!email) {
      throw new UnauthorizedException("Supabase user email is missing");
    }

    return { email, fullName };
  }

  private normalizeEmail(email: string) {
    return String(email || "").trim().toLowerCase();
  }

  private hashTenantSeed(seed: string) {
    let hash = 2166136261;

    for (let index = 0; index < seed.length; index += 1) {
      hash ^= seed.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }

    return (hash >>> 0).toString(36);
  }

  private buildSignupTenantId(email: string) {
    return `signup-${this.hashTenantSeed(this.normalizeEmail(email))}`;
  }

  private async findExistingTenantIdForEmail(email: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          include: {
            organization: {
              select: { tenantId: true },
            },
          },
        },
      },
    });

    const membershipTenantIds = Array.from(
      new Set(
        (user?.memberships || [])
          .map((membership) => membership.organization?.tenantId)
          .filter((tenantId): tenantId is string => !!tenantId),
      ),
    );

    const nonDefaultTenantIds = membershipTenantIds.filter((tenantId) => tenantId !== DEFAULT_TENANT_ID);
    if (nonDefaultTenantIds.length > 0) {
      return nonDefaultTenantIds[0];
    }

    if (membershipTenantIds.length > 0) {
      return membershipTenantIds[0];
    }

    const derivedSignupTenantId = this.buildSignupTenantId(email);
    const [existingOrganization, existingOnboarding] = await Promise.all([
      this.prisma.organization.findUnique({
        where: { tenantId: derivedSignupTenantId },
        select: { tenantId: true },
      }),
      this.prisma.onboardingSession.findUnique({
        where: { tenantId: derivedSignupTenantId },
        select: { tenantId: true },
      }),
    ]);

    if (existingOrganization?.tenantId || existingOnboarding?.tenantId) {
      return derivedSignupTenantId;
    }

    return null;
  }

  private async resolveTenantIdForSupabaseLogin(email: string, requestedTenantId: string) {
    const normalizedRequestedTenantId = String(requestedTenantId || "").trim() || DEFAULT_TENANT_ID;
    if (normalizedRequestedTenantId !== DEFAULT_TENANT_ID) {
      return normalizedRequestedTenantId;
    }

    return (await this.findExistingTenantIdForEmail(email)) || normalizedRequestedTenantId;
  }

  private async ensureTenantMembership(email: string, fullName: string, tenantId: string, role: UserRole) {
    const user = await this.prisma.user.upsert({
      where: { email },
      create: {
        email,
        fullName,
      },
      update: {
        fullName,
      },
    });

    const organization = await this.prisma.organization.upsert({
      where: { tenantId },
      create: {
        tenantId,
        name: `${fullName || "Workspace"} Workspace`,
      },
      update: {},
    });

    await this.prisma.membership.upsert({
      where: {
        userId_organizationId: {
          userId: user.id,
          organizationId: organization.id,
        },
      },
      create: {
        userId: user.id,
        organizationId: organization.id,
        role,
      },
      update: {
        role,
      },
    });
  }

  startOAuth(providerInput: string, tenantId: string, role: UserRole, returnTo?: string) {
    const provider = this.providerFromValue(providerInput);

    if (provider === "google") {
      return this.startGoogleOAuth(tenantId, role, returnTo);
    }

    const config = this.ensureProviderConfig(provider);
    const statePayload = Buffer.from(
      JSON.stringify({ tenantId, role, returnTo: returnTo || "/", provider }),
      "utf8",
    ).toString("base64url");

    const authUrl = new URL(config.authorizeUrl);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("redirect_uri", config.callbackUrl);
    const scope =
      provider === "twitter"
        ? process.env.OAUTH_TWITTER_SCOPE || "tweet.read users.read users.email offline.access"
        : "openid profile email offline_access";
    authUrl.searchParams.set("scope", scope);
    authUrl.searchParams.set("state", statePayload);

    return { url: authUrl.toString() };
  }

  async handleOAuthCallback(providerInput: string, code: string, state: string) {
    const provider = this.providerFromValue(providerInput);
    return this.issueOAuthLogin(provider, code, state);
  }

  startGoogleOAuth(tenantId: string, role: UserRole, returnTo?: string) {
    const client = this.oauthClient();
    const statePayload = Buffer.from(
      JSON.stringify({ tenantId, role, returnTo: returnTo || "/" }),
      "utf8",
    ).toString("base64url");

    const url = client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: ["openid", "email", "profile"],
      state: statePayload,
    });

    return { url };
  }

  async handleGoogleOAuthCallback(code: string, state: string) {
    return this.issueOAuthLogin("google", code, state);
  }

  async loginWithSupabaseToken(accessToken: string, tenantId: string, role: UserRole, bridgeConfig?: SupabaseBridgeConfig) {
    const profile = await this.getSupabaseUser(accessToken, bridgeConfig);
    const resolvedTenantId = await this.resolveTenantIdForSupabaseLogin(profile.email, tenantId);
    await this.ensureTenantMembership(profile.email, profile.fullName, resolvedTenantId, role);
    const issued = this.issueTokens(profile.email, profile.fullName, resolvedTenantId, role);

    await this.audit.log({
      tenantId: resolvedTenantId,
      actorEmail: profile.email,
      action: "auth.supabase.bridge",
      resource: "auth",
      outcome: "success",
      details: "Supabase token bridged to dashboard session",
    });

    void this.mail.sendLoginNotification(profile.email, profile.fullName);

    return {
      ...issued,
      email: profile.email,
      fullName: profile.fullName,
      tenantId: resolvedTenantId,
    };
  }

  async devLogin(email: string, fullName: string, tenantId: string, role: UserRole) {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEV_LOGIN !== "true") {
      throw new UnauthorizedException("Dev login is disabled in production");
    }

    const issued = this.issueTokens(email, fullName, tenantId, role);
    await this.audit.log({
      tenantId,
      actorEmail: email,
      action: "auth.dev.login",
      resource: "auth",
      outcome: "success",
      details: "Development login used",
    });

    return issued;
  }

  async refresh(refreshToken: string) {
    const payload = this.validate(refreshToken, "refresh");
    const issued = this.issueTokens(payload.email, payload.fullName, payload.tenantId, payload.role);

    await this.audit.log({
      tenantId: payload.tenantId,
      actorEmail: payload.email,
      action: "auth.token.refresh",
      resource: "auth",
      outcome: "success",
      details: "Access token refreshed",
    });

    return issued;
  }

  validate(token: string, expectedType: "access" | "refresh") {
    try {
      const payload = jwt.verify(token, this.secret) as AuthUser;
      if (payload.tokenType !== expectedType) {
        throw new UnauthorizedException("Token type mismatch");
      }
      return payload;
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }
  }

  async issueBridgeToken(supabaseAccessToken: string, tenantId: string, role: UserRole, bridgeConfig?: SupabaseBridgeConfig) {
    const profile = await this.getSupabaseUser(supabaseAccessToken, bridgeConfig);
    const resolvedTenantId = await this.resolveTenantIdForSupabaseLogin(profile.email, tenantId);
    await this.ensureTenantMembership(profile.email, profile.fullName, resolvedTenantId, role);
    const issued = this.issueTokens(profile.email, profile.fullName, resolvedTenantId, role);

    const token = randomBytes(32).toString("hex");
    this.bridgeTokenStore.set(token, {
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      email: profile.email,
      fullName: profile.fullName,
      tenantId: resolvedTenantId,
      role,
      expiresAt: Date.now() + BRIDGE_TOKEN_TTL_MS,
    });

    this.purgeStaleBridgeTokens();

    await this.audit.log({
      tenantId: resolvedTenantId,
      actorEmail: profile.email,
      action: "auth.bridge.token.issued",
      resource: "auth",
      outcome: "success",
      details: "One-time bridge token issued for cross-device session handoff",
    });

    return { bridgeToken: token, email: profile.email, tenantId: resolvedTenantId };
  }

  exchangeBridgeToken(token: string) {
    const entry = this.bridgeTokenStore.get(token);

    if (!entry) {
      throw new UnauthorizedException("Bridge token not found or already used");
    }

    if (Date.now() > entry.expiresAt) {
      this.bridgeTokenStore.delete(token);
      throw new UnauthorizedException("Bridge token has expired");
    }

    this.bridgeTokenStore.delete(token);

    return {
      accessToken: entry.accessToken,
      refreshToken: entry.refreshToken,
      tokenType: "Bearer" as const,
      email: entry.email,
      fullName: entry.fullName,
      tenantId: entry.tenantId,
      role: entry.role,
    };
  }

  async getFreshUser(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
      select: {
        fullName: true,
        profilePhoto: true,
      },
    });
  }

  async updateProfilePhoto(email: string, photoPath: string) {
    return this.prisma.user.update({
      where: { email },
      data: { profilePhoto: photoPath },
    });
  }

  private purgeStaleBridgeTokens() {
    const now = Date.now();
    for (const [key, entry] of this.bridgeTokenStore) {
      if (now > entry.expiresAt) {
        this.bridgeTokenStore.delete(key);
      }
    }
  }
}

