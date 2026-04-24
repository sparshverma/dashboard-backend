/** @type {import('next').NextConfig} */
function normalizeApiOrigin(rawBase) {
  const trimmed = String(rawBase || "").replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed.slice(0, -4) : trimmed;
}

const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL;
const apiOrigin = configuredApiUrl ? normalizeApiOrigin(configuredApiUrl) : null;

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
    if (!apiOrigin) {
      return [];
    }

    return [
      { source: "/api", destination: `${apiOrigin}/api` },
      { source: "/api/:path*", destination: `${apiOrigin}/api/:path*` },
    ];
  },
};

export default nextConfig;
