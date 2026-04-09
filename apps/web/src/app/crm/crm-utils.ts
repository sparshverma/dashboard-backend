import { API_BASE, fetchWithAuth, getTenantId } from "../../lib/auth";

export const DEAL_STAGES = ["Lead", "Contacted", "Proposal", "Negotiation", "Won", "Lost"] as const;

export const CRM_CURRENCY_OPTIONS = ["usd", "eur", "gbp"] as const;

export function buildCrmHeaders(init?: HeadersInit) {
  const tenantId = getTenantId();

  return {
    ...(init || {}),
    ...(tenantId ? { "x-tenant-id": tenantId } : {}),
  } as HeadersInit;
}

export async function crmFetch(url: string, init: RequestInit = {}) {
  const normalizedUrl = url.startsWith("http")
    ? url
    : `${API_BASE}${url.startsWith("/") ? url : `/${url}`}`;

  return fetchWithAuth(normalizedUrl, init, getTenantId() || "");
}

export async function crmFetchJson<T>(url: string, init: RequestInit = {}) {
  const response = await crmFetch(url, init);

  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }

  return (await response.json()) as T;
}

export function formatCurrency(amount: number, currency = "usd") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

export function formatDate(value?: string | null) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

export function formatDateTime(value?: string | null) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}