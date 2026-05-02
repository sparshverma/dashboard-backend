/**
 * Tier-3: Typed analytics response envelope.
 *
 * Every analytics endpoint returns one of two shapes:
 *
 *   Success: { ok: true,  sourceKey, data: T, syncStatus? }
 *   Failure: { ok: false, sourceKey, errorCode, message, partial, requestId? }
 *
 * The AnalyticsResilienceFilter already produces the failure shape for uncaught
 * exceptions. Controllers call `okEnvelope()` to produce the success shape so
 * the frontend can distinguish data from error with a single `ok` flag check.
 */

export type AnalyticsSyncStatus = {
  imported: number;
  sourceKey: string;
  errorCode?: string;
  message?: string;
};

export type AnalyticsOkEnvelope<T> = {
  ok: true;
  sourceKey: string;
  data: T;
  syncStatus?: AnalyticsSyncStatus;
};

export type AnalyticsErrorEnvelope = {
  ok: false;
  partial: true;
  sourceKey: string;
  errorCode: string;
  message: string;
  requestId?: string;
};

export type AnalyticsEnvelope<T> = AnalyticsOkEnvelope<T> | AnalyticsErrorEnvelope;

export function okEnvelope<T>(sourceKey: string, data: T, syncStatus?: AnalyticsSyncStatus): AnalyticsOkEnvelope<T> {
  return syncStatus ? { ok: true, sourceKey, data, syncStatus } : { ok: true, sourceKey, data };
}

export function errEnvelope(sourceKey: string, errorCode: string, message: string, requestId?: string): AnalyticsErrorEnvelope {
  return { ok: false, partial: true, sourceKey, errorCode, message, ...(requestId ? { requestId } : {}) };
}
