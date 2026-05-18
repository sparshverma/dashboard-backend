import { Injectable, Logger } from "@nestjs/common";
import { Resend } from "resend";

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly resend: Resend | null;
  private readonly from: string;

  constructor() {
    const apiKey = process.env.RESEND_API_KEY;
    this.from = process.env.EMAIL_FROM || "noreply@zitboard.dev";

    if (!apiKey) {
      this.logger.warn("RESEND_API_KEY is not set — transactional emails are disabled");
      this.resend = null;
    } else {
      this.resend = new Resend(apiKey);
    }
  }

  async sendWelcome(toEmail: string, fullName: string): Promise<void> {
    const displayName = fullName || toEmail;
    await this.send(
      toEmail,
      "Welcome — you're in!",
      `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
        <h2 style="color:#111;margin-bottom:8px">Welcome, ${displayName}!</h2>
        <p style="color:#444;line-height:1.6">Your account has been created and you're all set. We're glad to have you on board.</p>
        <p style="color:#444;line-height:1.6">If you have any questions, just reply to this email and we'll be happy to help.</p>
        <hr style="border:none;border-top:1px solid #eee;margin:24px 0"/>
        <p style="color:#888;font-size:13px">You're receiving this because you just signed up. If this wasn't you, please contact us immediately.</p>
      </div>`,
    );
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
