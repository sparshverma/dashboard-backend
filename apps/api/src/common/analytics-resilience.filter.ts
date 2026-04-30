import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { randomUUID } from "crypto";

/**
 * Routes that must NEVER return a raw 5xx error page. The dashboard frontend
 * depends on every analytics, plugin and hiring path returning a typed JSON
 * payload (with HTTP 200) so it can render warnings inline instead of a hard
 * red error card.
 *
 * If an exception escapes a controller (or is thrown by a guard, interceptor,
 * pipe, or DI bootstrap), this filter converts it to:
 *   { ok: false, partial: true, sourceKey, errorCode: "DATA_UNAVAILABLE", message, requestId }
 *
 * Authentication failures (401/403) are passed through unchanged so the UI
 * can correctly drop the session and redirect to login.
 */
const RESILIENT_PATH_PATTERNS: Array<{ pattern: RegExp; sourceKey: string }> = [
  { pattern: /^\/api\/analytics\/sales-trend/i, sourceKey: "sales-trend" },
  { pattern: /^\/api\/analytics\/sales-forecast/i, sourceKey: "sales-forecast" },
  { pattern: /^\/api\/analytics\/hiring-funnel/i, sourceKey: "hiring-funnel" },
  { pattern: /^\/api\/analytics\/recommendations/i, sourceKey: "recommendations" },
  { pattern: /^\/api\/hiring\/analytics/i, sourceKey: "hiring-analytics" },
  { pattern: /^\/api\/sales\/monthly/i, sourceKey: "sales-monthly" },
  { pattern: /^\/api\/sales\/categories/i, sourceKey: "sales-categories" },
  { pattern: /^\/api\/sales\/analytics/i, sourceKey: "sales-analytics" },
  { pattern: /^\/api\/sales\/trends/i, sourceKey: "sales-trends" },
  { pattern: /^\/api\/sales\/schema/i, sourceKey: "sales-schema" },
  { pattern: /^\/api\/plugins\/analytics\/refresh\/sales/i, sourceKey: "plugin-refresh-sales" },
  { pattern: /^\/api\/plugins\/analytics\/refresh\/hiring/i, sourceKey: "plugin-refresh-hiring" },
];

function matchSourceKey(path: string): string | null {
  for (const entry of RESILIENT_PATH_PATTERNS) {
    if (entry.pattern.test(path)) return entry.sourceKey;
  }
  return null;
}

@Catch()
export class AnalyticsResilienceFilter implements ExceptionFilter {
  private readonly logger = new Logger(AnalyticsResilienceFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const path = String(request?.originalUrl || request?.url || "");
    const sourceKey = matchSourceKey(path);

    // Always pass through auth failures so the UI can clear sessions correctly.
    if (status === HttpStatus.UNAUTHORIZED || status === HttpStatus.FORBIDDEN) {
      return this.passthrough(exception, status, response);
    }

    // Validation errors (400/422): pass through so clients see field-level details.
    if (status >= 400 && status < 500) {
      return this.passthrough(exception, status, response);
    }

    if (!sourceKey) {
      // Not a resilient analytics path - preserve normal Nest behaviour.
      return this.passthrough(exception, status, response);
    }

    const requestId =
      String(request?.headers?.["x-request-id"] || "") || randomUUID();

    const message =
      exception instanceof Error
        ? exception.message
        : typeof exception === "string"
          ? exception
          : "Unexpected analytics failure";

    const stack = exception instanceof Error ? exception.stack : undefined;
    this.logger.error(
      `[${requestId}] Resilient catch | path=${path} sourceKey=${sourceKey} | ${message}`,
      stack,
    );

    response.setHeader("x-request-id", requestId);
    response.status(HttpStatus.OK).json({
      ok: false,
      partial: true,
      sourceKey,
      errorCode: "DATA_UNAVAILABLE",
      message,
      requestId,
    });
  }

  private passthrough(exception: unknown, status: number, response: Response) {
    if (exception instanceof HttpException) {
      const payload = exception.getResponse();
      response.status(status).json(
        typeof payload === "object" ? payload : { statusCode: status, message: String(payload) },
      );
      return;
    }

    const message =
      exception instanceof Error ? exception.message : "Internal server error";
    response.status(status).json({ statusCode: status, message });
  }
}
