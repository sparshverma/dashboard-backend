import type { Request } from "express";

export const ACCESS_COOKIE_NAMES = [
  "dashboard_access_token",
  "access_token",
  "dashboardToken",
] as const;

export const REFRESH_COOKIE_NAMES = [
  "dashboard_refresh_token",
  "refresh_token",
  "dashboardRefreshToken",
] as const;

type HeaderReadableRequest = Pick<Request, "headers"> & {
  header(name: string): string | undefined;
};

function getCookieValue(req: Pick<Request, "headers">, key: string) {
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

function getFirstCookieValue(req: Pick<Request, "headers">, keys: readonly string[]) {
  for (const key of keys) {
    const value = getCookieValue(req, key);
    if (value) {
      return value;
    }
  }

  return undefined;
}

export function resolveAccessToken(req: HeaderReadableRequest, authorization?: string) {
  const bearerToken = (authorization || req.header("authorization") || "").replace("Bearer ", "").trim();
  if (bearerToken) {
    return bearerToken;
  }

  return (getFirstCookieValue(req, ACCESS_COOKIE_NAMES) || "").trim();
}

export function resolveRefreshToken(req: Pick<Request, "headers">, providedRefreshToken?: string) {
  return (providedRefreshToken || getFirstCookieValue(req, REFRESH_COOKIE_NAMES) || "").trim();
}
