import { Injectable, Logger } from "@nestjs/common";
import { Resend } from "resend";

type OnboardingAnswers = {
  "common-workspace"?: { firstName?: string; lastName?: string; organizationName?: string; location?: string; timezone?: string };
  "plugin-selection"?: { pluginScope?: string };
  "sales-required"?: { companyName?: string; valueEstimate?: number; source?: string };
  "hiring-required"?: { stage?: string; source?: string };
  "_system"?: {
    salesInsight?: { summary?: string; riskLevel?: string; recommendation?: string };
    dashboardAnalysis?: { summary?: string; highlights?: string[] };
  };
};

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly resend: Resend | null;
  private readonly from: string;
  private readonly logoUrl: string;

  constructor() {
    const apiKey = process.env.RESEND_API_KEY;
    this.from = process.env.EMAIL_FROM || "noreply@zitboard.dev";
    this.logoUrl = `${(process.env.FRONTEND_URL || "https://www.zitboard.dev").replace(/\/$/, "")}/logo_nobg.jpg`;

    if (!apiKey) {
      this.logger.warn("RESEND_API_KEY is not set — transactional emails are disabled");
      this.resend = null;
    } else {
      this.resend = new Resend(apiKey);
    }
  }

  async sendOnboardingComplete(toEmail: string, fullName: string, answers: unknown): Promise<void> {
    const data = (answers ?? {}) as OnboardingAnswers;
    const workspace = data["common-workspace"] ?? {};
    const plugins = data["plugin-selection"] ?? {};
    const sales = data["sales-required"] ?? {};
    const hiring = data["hiring-required"] ?? {};
    const system = data["_system"] ?? {};

    const firstName = workspace.firstName || fullName.split(" ")[0] || "there";
    const orgName = workspace.organizationName || "your organisation";
    const location = [workspace.location, workspace.timezone].filter(Boolean).join(" · ");
    const scope = plugins.pluginScope ?? "both";

    const dashboardUrl = process.env.DASHBOARD_URL || "https://app.zitboard.dev";
    const scopeLabel: Record<string, string> = { sales: "Sales", hiring: "Hiring", both: "Sales + Hiring" };
    const sourceLabel: Record<string, string> = { "google-sheets": "Google Sheets", csv: "CSV upload", webhook: "Webhook", crm: "CRM" };

    const salesHtml = (scope === "sales" || scope === "both") && (sales.companyName || sales.source)
      ? `<tr><td style="padding:6px 0;color:#666;font-size:14px">Sales pipeline</td>
           <td style="padding:6px 0;color:#111;font-size:14px;text-align:right">
             ${sales.companyName ? `<strong>${sales.companyName}</strong>` : ""}
             ${sales.valueEstimate ? ` · ₹${Number(sales.valueEstimate).toLocaleString()} est.` : ""}
             ${sales.source ? `<br/><span style="color:#888;font-size:12px">${sourceLabel[sales.source] ?? sales.source}</span>` : ""}
           </td></tr>`
      : "";

    const hiringHtml = (scope === "hiring" || scope === "both") && hiring.source
      ? `<tr><td style="padding:6px 0;color:#666;font-size:14px">Hiring pipeline</td>
           <td style="padding:6px 0;color:#111;font-size:14px;text-align:right">
             Stage: <strong>${hiring.stage ?? "applied"}</strong>
             <br/><span style="color:#888;font-size:12px">${sourceLabel[hiring.source ?? ""] ?? hiring.source}</span>
           </td></tr>`
      : "";

    const insightHtml = system.dashboardAnalysis?.summary
      ? `<div style="background:#f8f9fa;border-left:3px solid #111;border-radius:4px;padding:14px 16px;margin-top:20px">
           <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#111;text-transform:uppercase;letter-spacing:.05em">AI First Look</p>
           <p style="margin:0;color:#444;font-size:14px;line-height:1.6">${system.dashboardAnalysis.summary}</p>
           ${(system.dashboardAnalysis.highlights ?? []).length
             ? `<ul style="margin:10px 0 0;padding-left:18px;color:#555;font-size:13px">
                  ${system.dashboardAnalysis.highlights!.map((h) => `<li style="margin-bottom:4px">${h}</li>`).join("")}
                </ul>`
             : ""}
         </div>`
      : "";

    const html = `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:580px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden;border:1px solid #eee">
  <div style="background:#111;padding:28px 32px;text-align:center">
    <img src="${this.logoUrl}" alt="Zitboard" style="height:48px;width:auto;display:inline-block"/>
  </div>

  <div style="padding:32px 32px 24px">
    <h1 style="color:#111;font-size:22px;margin:0 0 16px;font-weight:700">You're all set, ${firstName}! 🎉</h1>

    <p style="color:#444;font-size:15px;line-height:1.7;margin:0 0 12px">
      Well, look at you — fully onboarded and ready to make data-driven decisions like it's your full-time job
      (because now it kind of is). Your workspace is live, your pipelines are connected, and your AI insights
      are already warming up. We'd say "good luck", but honestly you won't need it.
    </p>
    <p style="color:#444;font-size:15px;line-height:1.7;margin:0 0 24px">
      Here's a quick recap of what you set up:
    </p>

    <table style="width:100%;border-collapse:collapse;border-top:1px solid #eee">
      <tr>
        <td style="padding:10px 0;color:#666;font-size:14px;border-bottom:1px solid #f5f5f5">Organisation</td>
        <td style="padding:10px 0;color:#111;font-size:14px;font-weight:600;text-align:right;border-bottom:1px solid #f5f5f5">${orgName}</td>
      </tr>
      ${location ? `<tr>
        <td style="padding:10px 0;color:#666;font-size:14px;border-bottom:1px solid #f5f5f5">Location</td>
        <td style="padding:10px 0;color:#111;font-size:14px;text-align:right;border-bottom:1px solid #f5f5f5">${location}</td>
      </tr>` : ""}
      <tr>
        <td style="padding:10px 0;color:#666;font-size:14px;border-bottom:1px solid #f5f5f5">Modules activated</td>
        <td style="padding:10px 0;color:#111;font-size:14px;font-weight:600;text-align:right;border-bottom:1px solid #f5f5f5">${scopeLabel[scope] ?? scope}</td>
      </tr>
      ${salesHtml}
      ${hiringHtml}
    </table>

    ${insightHtml}

    <div style="margin-top:28px;text-align:center">
      <a href="${dashboardUrl}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:13px 30px;border-radius:6px;font-size:14px;font-weight:600;letter-spacing:.02em">
        Open your dashboard &rarr;
      </a>
    </div>
  </div>

  <div style="padding:20px 32px;background:#fafafa;border-top:1px solid #eee">
    <p style="margin:0;color:#aaa;font-size:12px;text-align:center;line-height:1.6">
      You&rsquo;re receiving this because you just completed onboarding on Zitboard.
      Questions? Reply to this email and we&rsquo;ll get back to you.
    </p>
  </div>
</div>`;

    await this.send(toEmail, `Welcome to Zitboard, ${firstName}! Your workspace is ready`, html);
  }

  async sendLoginNotification(toEmail: string, fullName: string): Promise<void> {
    const displayName = fullName || toEmail;
    const time = new Date().toUTCString();
    await this.send(
      toEmail,
      "New sign-in to your account",
      `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
        <h2 style="color:#111;margin-bottom:8px">New sign-in detected</h2>
        <p style="color:#444;line-height:1.6">Hi ${displayName},</p>
        <p style="color:#444;line-height:1.6">You just signed in to your account at <strong>${time}</strong>.</p>
        <p style="color:#444;line-height:1.6">If this was you, no action is needed. If you didn't sign in, please secure your account immediately.</p>
        <hr style="border:none;border-top:1px solid #eee;margin:24px 0"/>
        <p style="color:#888;font-size:13px">This is an automated security notification.</p>
      </div>`,
    );
  }

  async sendLogoutNotification(toEmail: string, fullName: string): Promise<void> {
    const displayName = fullName || toEmail;
    const time = new Date().toUTCString();
    await this.send(
      toEmail,
      "You have been signed out",
      `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
        <h2 style="color:#111;margin-bottom:8px">Signed out successfully</h2>
        <p style="color:#444;line-height:1.6">Hi ${displayName},</p>
        <p style="color:#444;line-height:1.6">You were signed out of your account at <strong>${time}</strong>.</p>
        <p style="color:#444;line-height:1.6">If you didn't do this, your session may have been terminated by someone else — please sign in and change your password.</p>
        <hr style="border:none;border-top:1px solid #eee;margin:24px 0"/>
        <p style="color:#888;font-size:13px">This is an automated security notification.</p>
      </div>`,
    );
  }

  private async send(to: string, subject: string, html: string): Promise<void> {
    if (!this.resend) {
      this.logger.warn(`Email skipped (service not configured): "${subject}" → ${to}`);
      return;
    }

    try {
      const { error } = await this.resend.emails.send({ from: this.from, to, subject, html });
      if (error) {
        this.logger.error(`Resend API error sending "${subject}" to ${to}: ${JSON.stringify(error)}`);
      } else {
        this.logger.log(`Email sent: "${subject}" → ${to}`);
      }
    } catch (err) {
      this.logger.error(`Failed to send email to ${to}: ${String(err)}`);
    }
  }
}
