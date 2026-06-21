import { Controller, Get, Query, Res, BadRequestException } from "@nestjs/common";
import { Response } from "express";
import { PrismaService } from "../prisma/prisma.service";
import { encrypt } from "./crypto-helper";
import axios from "axios";

@Controller("integrations")
export class OAuthController {
  constructor(private readonly prisma: PrismaService) {}

  // ── HubSpot OAuth ───────────────────────────────────────────────────

  @Get("hubspot/authorize")
  async authorizeHubspot(@Query("tenantId") tenantId: string, @Res() res: Response) {
    if (!tenantId) {
      throw new BadRequestException("tenantId query parameter is required");
    }

    const clientId = process.env.HUBSPOT_CLIENT_ID || "";
    const redirectUri = process.env.HUBSPOT_REDIRECT_URI || "http://localhost:4000/api/integrations/hubspot/callback";
    const scopes = "crm.objects.deals.read crm.objects.contacts.read oauth";

    const authorizationUrl = `https://app.hubspot.com/oauth/authorize?` + new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: scopes,
      state: tenantId,
    });

    return res.redirect(authorizationUrl);
  }

  @Get("hubspot/callback")
  async hubspotCallback(
    @Query("code") code: string,
    @Query("state") tenantId: string,
    @Res() res: Response,
  ) {
    if (!code || !tenantId) {
      throw new BadRequestException("Missing code or state context");
    }

    const clientId = process.env.HUBSPOT_CLIENT_ID || "";
    const clientSecret = process.env.HUBSPOT_CLIENT_SECRET || "";
    const redirectUri = process.env.HUBSPOT_REDIRECT_URI || "http://localhost:4000/api/integrations/hubspot/callback";

    try {
      const response = await axios.post("https://api.hubapi.com/oauth/v1/token", new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code,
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

      const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
      return res.redirect(`${frontendUrl}/onboarding?syncSource=hubspot&status=success`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
      return res.redirect(`${frontendUrl}/onboarding?syncSource=hubspot&status=error&message=${encodeURIComponent(msg)}`);
    }
  }

  // ── Salesforce OAuth ────────────────────────────────────────────────

  @Get("salesforce/authorize")
  async authorizeSalesforce(@Query("tenantId") tenantId: string, @Res() res: Response) {
    if (!tenantId) {
      throw new BadRequestException("tenantId query parameter is required");
    }

    const clientId = process.env.SALESFORCE_CLIENT_ID || "";
    const redirectUri = process.env.SALESFORCE_REDIRECT_URI || "http://localhost:4000/api/integrations/salesforce/callback";

    const authorizationUrl = `https://login.salesforce.com/services/oauth2/authorize?` + new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      state: tenantId,
    });

    return res.redirect(authorizationUrl);
  }

  @Get("salesforce/callback")
  async salesforceCallback(
    @Query("code") code: string,
    @Query("state") tenantId: string,
    @Res() res: Response,
  ) {
    if (!code || !tenantId) {
      throw new BadRequestException("Missing code or state context");
    }

    const clientId = process.env.SALESFORCE_CLIENT_ID || "";
    const clientSecret = process.env.SALESFORCE_CLIENT_SECRET || "";
    const redirectUri = process.env.SALESFORCE_REDIRECT_URI || "http://localhost:4000/api/integrations/salesforce/callback";

    try {
      const response = await axios.post("https://login.salesforce.com/services/oauth2/token", new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code,
      }), {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });

      const { access_token, refresh_token, expires_in } = response.data;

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

      const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
      return res.redirect(`${frontendUrl}/onboarding?syncSource=salesforce&status=success`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
      return res.redirect(`${frontendUrl}/onboarding?syncSource=salesforce&status=error&message=${encodeURIComponent(msg)}`);
    }
  }
}
