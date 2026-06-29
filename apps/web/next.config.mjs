/** @type {import('next').NextConfig} */
export function normalizeApiOrigin(rawBase) {
  const trimmed = String(rawBase || "").replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed.slice(0, -4) : trimmed;
}

export function resolveApiOrigin(env = process.env) {
  const configuredApiUrl = String(env.NEXT_PUBLIC_API_URL || "").trim();
  return configuredApiUrl ? normalizeApiOrigin(configuredApiUrl) : null;
}

export function assertProductionApiOrigin(apiOrigin, env = process.env) {
  if (String(env.NODE_ENV || "").trim() === "production" && !apiOrigin) {
    throw new Error("NEXT_PUBLIC_API_URL must be set for production builds so /api rewrites can target the deployed API.");
  }
}

export function buildApiRewrites(apiOrigin) {
  if (!apiOrigin) {
    return [];
  }

  return [
    { source: "/api", destination: `${apiOrigin}/api` },
    { source: "/api/:path*", destination: `${apiOrigin}/api/:path*` },
    { source: "/uploads/:path*", destination: `${apiOrigin}/uploads/:path*` },
  ];
}

const apiOrigin = resolveApiOrigin(process.env);
assertProductionApiOrigin(apiOrigin, process.env);

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" },
];

const nextConfig = {
  typedRoutes: true,
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async rewrites() {
    return buildApiRewrites(apiOrigin);
  },
};

export default nextConfig;
