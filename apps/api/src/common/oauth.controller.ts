import { Controller, Get, Query, Res, Req, BadRequestException, Logger, Delete } from "@nestjs/common";
import { Request, Response } from "express";
import { PrismaService } from "../prisma/prisma.service";
import { encrypt } from "./crypto-helper";
import axios from "axios";
import * as crypto from "node:crypto";
import { HubspotSalesConnector, SalesforceSalesConnector } from "./sales-connectors";

// ── PKCE Helpers ──────────────────────────────────────────────────────

interface OAuthStateEntry {
  tenantId: string;
  codeVerifier: string;
  expiresAt: number;
  redirectPath?: string;
}

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

function generateCodeVerifier(): string {
  // RFC 7636: 43–128 characters from [A-Z, a-z, 0-9, -, ., _, ~]
  return crypto.randomBytes(64).toString("base64url").slice(0, 128);
}

function computeCodeChallenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier).digest("base64url");
}

@Controller("integrations")
export class OAuthController {
  private readonly logger = new Logger(OAuthController.name);
  /** Short-lived store mapping OAuth state nonces to tenantId + PKCE code verifier. */
  private readonly oauthStateStore = new Map<string, OAuthStateEntry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly salesforce: SalesforceSalesConnector,
    private readonly hubspot: HubspotSalesConnector,
  ) { }

  /** Remove expired entries from the OAuth state store. */
  private purgeExpiredOAuthStates(): void {
    const now = Date.now();
    for (const [key, entry] of this.oauthStateStore) {
      if (entry.expiresAt < now) {
        this.oauthStateStore.delete(key);
      }
    }
  }

  // ── HubSpot OAuth ───────────────────────────────────────────────────

  @Get("hubspot/authorize")
  async authorizeHubspot(
    @Query("tenantId") tenantId: string,
    @Query("redirectPath") redirectPath: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!tenantId) {
      throw new BadRequestException("tenantId query parameter is required");
    }

    const sfCred = await this.prisma.integrationCredential.findUnique({
      where: {
        tenantId_provider: {
          tenantId,
          provider: "salesforce",
        },
      },
    });
    if (sfCred) {
      const host = req.get("host");
      const origin = req.get("origin") || req.get("referer");
      let fallbackFrontend = "https://jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";
      if (host && (host.includes("localhost") || host.includes("127.0.0.1"))) {
        fallbackFrontend = "http://localhost:3000";
      }
      const frontendUrl = process.env.FRONTEND_URL || origin || fallbackFrontend;
      const targetRedirect = redirectPath || "/onboarding/setup";
      return res.redirect(`${frontendUrl}${targetRedirect}?syncSource=hubspot&status=error&message=${encodeURIComponent("Salesforce is already connected. Please disconnect Salesforce first.")}`);
    }

    await this.clearGoogleSheetsData(tenantId);

    const host = req.get("host");
    const protocol = req.protocol;
    const defaultRedirect = `${protocol}://${host}/api/integrations/hubspot/callback`;

    const clientId = process.env.HUBSPOT_CLIENT_ID || "";
    const redirectUri = process.env.HUBSPOT_REDIRECT_URL || defaultRedirect;
    const scopes = "crm.objects.deals.read crm.objects.contacts.read oauth";

    // PKCE: Generate code_verifier and code_challenge
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = computeCodeChallenge(codeVerifier);

    // Use a random nonce as the OAuth state to avoid collisions and map back to tenantId + verifier
    const stateNonce = crypto.randomBytes(24).toString("base64url");

    this.purgeExpiredOAuthStates();
    this.oauthStateStore.set(stateNonce, {
      tenantId,
      codeVerifier,
      expiresAt: Date.now() + OAUTH_STATE_TTL_MS,
      redirectPath,
    });

    const authorizationUrl = `https://app.hubspot.com/oauth/authorize?` + new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: scopes,
      state: stateNonce,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    return res.redirect(authorizationUrl);
  }

  @Get("hubspot/callback")
  async hubspotCallback(
    @Query("code") code: string,
    @Query("state") stateNonce: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!code || !stateNonce) {
      throw new BadRequestException("Missing code or state context");
    }

    // Look up the stored PKCE verifier and tenantId from the state nonce
    const stateEntry = this.oauthStateStore.get(stateNonce);
    this.oauthStateStore.delete(stateNonce); // One-time use

    if (!stateEntry) {
      throw new BadRequestException("Invalid or expired OAuth state. Please try connecting HubSpot again.");
    }

    if (stateEntry.expiresAt < Date.now()) {
      throw new BadRequestException("OAuth session expired. Please try connecting HubSpot again.");
    }

    const { tenantId, codeVerifier, redirectPath } = stateEntry;

    const host = req.get("host");
    const protocol = req.protocol;
    const defaultRedirect = `${protocol}://${host}/api/integrations/hubspot/callback`;

    const clientId = process.env.HUBSPOT_CLIENT_ID || "";
    const clientSecret = process.env.HUBSPOT_CLIENT_SECRET || "";
    const redirectUri = process.env.HUBSPOT_REDIRECT_URL || defaultRedirect;

    try {
      const response = await axios.post("https://api.hubapi.com/oauth/v1/token", new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code,
        code_verifier: codeVerifier,
      }), {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });

      const { access_token, refresh_token, expires_in } = response.data;

      const expiresAt = new Date();
      expiresAt.setSeconds(expiresAt.getSeconds() + expires_in);

      await this.prisma.integrationCredential.upsert({
        where: {
          tenantId_provider: {
            tenantId,
            provider: "hubspot",
          },
        },
        create: {
          tenantId,
          provider: "hubspot",
          accessToken: encrypt(access_token),
          refreshToken: encrypt(refresh_token),
          expiresAt,
        },
        update: {
          accessToken: encrypt(access_token),
          refreshToken: encrypt(refresh_token),
          expiresAt,
        },
      });

      // Trigger HubSpot lead and opportunity extraction asynchronously in the background.
      this.logger.log(`HubSpot successfully connected for tenant ${tenantId}. Kicking off data extraction and cleaning pipeline...`);
      void this.hubspot.refresh(tenantId).catch((err) => {
        this.logger.error(`Initial HubSpot lead extraction failed for tenant ${tenantId}: ${err instanceof Error ? err.message : String(err)}`);
      });
      void this.hubspot.refreshRecords(tenantId).catch((err) => {
        this.logger.error(`Initial HubSpot record/opportunity extraction failed for tenant ${tenantId}: ${err instanceof Error ? err.message : String(err)}`);
      });

      const origin = req.get("origin") || req.get("referer");
      let fallbackFrontend = "https://jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";
      if (host && (host.includes("localhost") || host.includes("127.0.0.1"))) {
        fallbackFrontend = "http://localhost:3000";
      }
      const frontendUrl = process.env.FRONTEND_URL || origin || fallbackFrontend;

      return res.redirect(`${frontendUrl}${redirectPath}?syncSource=hubspot&status=success`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const origin = req.get("origin") || req.get("referer");
      let fallbackFrontend = "https://jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";
      if (host && (host.includes("localhost") || host.includes("127.0.0.1"))) {
        fallbackFrontend = "http://localhost:3000";
      }
      const frontendUrl = process.env.FRONTEND_URL || origin || fallbackFrontend;

      return res.redirect(`${frontendUrl}${redirectPath}?syncSource=hubspot&status=error&message=${encodeURIComponent(msg)}`);
    }
  }

  // ── Salesforce OAuth ────────────────────────────────────────────────

  @Get("salesforce/authorize")
  async authorizeSalesforce(
    @Query("tenantId") tenantId: string,
    @Query("redirectPath") redirectPath: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!tenantId) {
      throw new BadRequestException("tenantId query parameter is required");
    }

    const hsCred = await this.prisma.integrationCredential.findUnique({
      where: {
        tenantId_provider: {
          tenantId,
          provider: "hubspot",
        },
      },
    });
    if (hsCred) {
      const host = req.get("host");
      const origin = req.get("origin") || req.get("referer");
      let fallbackFrontend = "https://jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";
      if (host && (host.includes("localhost") || host.includes("127.0.0.1"))) {
        fallbackFrontend = "http://localhost:3000";
      }
      const frontendUrl = process.env.FRONTEND_URL || origin || fallbackFrontend;
      const targetRedirect = redirectPath || "/onboarding/setup";
      return res.redirect(`${frontendUrl}${targetRedirect}?syncSource=salesforce&status=error&message=${encodeURIComponent("HubSpot is already connected. Please disconnect HubSpot first.")}`);
    }

    await this.clearGoogleSheetsData(tenantId);

    const host = req.get("host");
    const protocol = req.protocol;
    const defaultRedirect = `${protocol}://${host}/api/integrations/salesforce/callback`;

    const clientId = process.env.SALESFORCE_CLIENT_ID || "";
    const redirectUri = process.env.SALESFORCE_REDIRECT_URL || defaultRedirect;

    // PKCE: Generate code_verifier and code_challenge
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = computeCodeChallenge(codeVerifier);

    // Use a random nonce as the OAuth state to avoid collisions and map back to tenantId + verifier
    const stateNonce = crypto.randomBytes(24).toString("base64url");

    this.purgeExpiredOAuthStates();
    this.oauthStateStore.set(stateNonce, {
      tenantId,
      codeVerifier,
      expiresAt: Date.now() + OAUTH_STATE_TTL_MS,
      redirectPath,
    });

    const authorizationUrl = `https://login.salesforce.com/services/oauth2/authorize?` + new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      state: stateNonce,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    return res.redirect(authorizationUrl);
  }

  @Get("salesforce/callback")
  async salesforceCallback(
    @Query("code") code: string,
    @Query("state") stateNonce: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!code || !stateNonce) {
      throw new BadRequestException("Missing code or state context");
    }

    // Look up the stored PKCE verifier and tenantId from the state nonce
    const stateEntry = this.oauthStateStore.get(stateNonce);
    this.oauthStateStore.delete(stateNonce); // One-time use

    if (!stateEntry) {
      throw new BadRequestException("Invalid or expired OAuth state. Please try connecting Salesforce again.");
    }

    if (stateEntry.expiresAt < Date.now()) {
      throw new BadRequestException("OAuth session expired. Please try connecting Salesforce again.");
    }

    const { tenantId, codeVerifier, redirectPath } = stateEntry;

    const host = req.get("host");
    const protocol = req.protocol;
    const defaultRedirect = `${protocol}://${host}/api/integrations/salesforce/callback`;

    const clientId = process.env.SALESFORCE_CLIENT_ID || "";
    const clientSecret = process.env.SALESFORCE_CLIENT_SECRET || "";
    const redirectUri = process.env.SALESFORCE_REDIRECT_URL || defaultRedirect;

    try {
      const response = await axios.post("https://login.salesforce.com/services/oauth2/token", new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code,
        code_verifier: codeVerifier,
      }), {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });

      const { access_token, refresh_token, expires_in, instance_url } = response.data;

      const expiresAt = new Date();
      if (expires_in) {
        expiresAt.setSeconds(expiresAt.getSeconds() + parseInt(expires_in));
      } else {
        expiresAt.setHours(expiresAt.getHours() + 2);
      }


      await this.prisma.integrationCredential.upsert({
        where: {
          tenantId_provider: {
            tenantId,
            provider: "salesforce",
          },
        },
        create: {
          tenantId,
          provider: "salesforce",
          accessToken: encrypt(JSON.stringify({ token: access_token, instanceUrl: instance_url })),
          refreshToken: encrypt(JSON.stringify({ token: refresh_token || "", instanceUrl: instance_url })),
          expiresAt,
        },
        update: {
          accessToken: encrypt(JSON.stringify({ token: access_token, instanceUrl: instance_url })),
          refreshToken: refresh_token ? encrypt(JSON.stringify({ token: refresh_token, instanceUrl: instance_url })) : undefined,
          expiresAt,
        },
      });

      // Trigger Salesforce lead and opportunity extraction asynchronously in the background.
      this.logger.log(`Salesforce successfully connected for tenant ${tenantId}. Kicking off data extraction and cleaning pipeline...`);
      void this.salesforce.refresh(tenantId).catch((err) => {
        this.logger.error(`Initial Salesforce lead extraction failed for tenant ${tenantId}: ${err instanceof Error ? err.message : String(err)}`);
      });
      void this.salesforce.refreshRecords(tenantId).catch((err) => {
        this.logger.error(`Initial Salesforce record/opportunity extraction failed for tenant ${tenantId}: ${err instanceof Error ? err.message : String(err)}`);
      });

      const origin = req.get("origin") || req.get("referer");
      let fallbackFrontend = "https://jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";
      if (host && (host.includes("localhost") || host.includes("127.0.0.1"))) {
        fallbackFrontend = "http://localhost:3000";
      }
      const frontendUrl = process.env.FRONTEND_URL || origin || fallbackFrontend;

      const targetRedirect = redirectPath || "/onboarding/setup";
      return res.redirect(`${frontendUrl}${targetRedirect}?syncSource=salesforce&status=success`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const origin = req.get("origin") || req.get("referer");
      let fallbackFrontend = "https://jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";
      if (host && (host.includes("localhost") || host.includes("127.0.0.1"))) {
        fallbackFrontend = "http://localhost:3000";
      }
      const frontendUrl = process.env.FRONTEND_URL || origin || fallbackFrontend;

      const targetRedirect = redirectPath || "/onboarding/setup";
      return res.redirect(`${frontendUrl}${targetRedirect}?syncSource=salesforce&status=error&message=${encodeURIComponent(msg)}`);
    }
  }

  @Get("status")
  async getConnectionStatus(@Query("tenantId") tenantId: string, @Query("provider") provider: string) {
    if (!tenantId || !provider) {
      throw new BadRequestException("Missing tenantId or provider");
    }
    const cred = await this.prisma.integrationCredential.findUnique({
      where: {
        tenantId_provider: {
          tenantId,
          provider,
        },
      },
    });
    return {
      connected: !!cred,
      expiresAt: cred ? cred.expiresAt.toISOString() : null,
    };
  }

  @Delete("disconnect")
  async disconnect(
    @Query("tenantId") tenantId: string,
    @Query("provider") provider: string,
  ) {
    if (!tenantId || !provider) {
      throw new BadRequestException("Missing tenantId or provider");
    }

    await this.prisma.integrationCredential.deleteMany({
      where: {
        tenantId,
        provider,
      },
    });

    if (provider === "salesforce" || provider === "hubspot") {
      await this.prisma.salesLead.deleteMany({
        where: {
          tenantId,
          source: provider,
        },
      });
      await this.prisma.salesRecord.deleteMany({
        where: {
          tenantId,
          channel: provider,
        },
      });
    }

    return { success: true };
  }

  private async clearGoogleSheetsData(tenantId: string) {
    // 1. Delete sales records and leads imported from google-sheets
    await this.prisma.salesLead.deleteMany({
      where: {
        tenantId,
        source: "google-sheets",
      },
    });

    await this.prisma.salesRecord.deleteMany({
      where: {
        tenantId,
        channel: "google-sheets",
      },
    });

    // 2. Clear Google Sheets link in onboarding session
    const session = await this.prisma.onboardingSession.findUnique({
      where: { tenantId },
      select: { id: true, answers: true },
    });

    if (session) {
      const answers =
        session.answers && typeof session.answers === "object" && !Array.isArray(session.answers)
          ? { ...(session.answers as Record<string, unknown>) }
          : {};

      const salesPayload =
        answers["sales-required"] && typeof answers["sales-required"] === "object" && !Array.isArray(answers["sales-required"])
          ? { ...(answers["sales-required"] as Record<string, unknown>) }
          : {};

      if (salesPayload.googleSheetsLink) {
        salesPayload.googleSheetsLink = "";

        await this.prisma.onboardingSession.update({
          where: { id: session.id },
          data: {
            answers: {
              ...answers,
              "sales-required": salesPayload,
            } as any,
          },
        });

        await this.prisma.onboardingStep.upsert({
          where: {
            sessionId_stepKey: {
              sessionId: session.id,
              stepKey: "sales-required",
            },
          },
          update: {
            payload: salesPayload as any,
          },
          create: {
            sessionId: session.id,
            stepKey: "sales-required",
            payload: salesPayload as any,
          },
        });
      }
    }
  }
}
