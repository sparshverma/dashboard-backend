/** @type {import('next').NextConfig} */
function normalizeApiOrigin(rawBase) {
  const trimmed = String(rawBase || "").replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed.slice(0, -4) : trimmed;
}

const apiOrigin = normalizeApiOrigin(process.env.NEXT_PUBLIC_API_URL || "https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io");

const nextConfig = {
  typedRoutes: true,
  async rewrites() {
    return [
      { source: "/api", destination: `${apiOrigin}/api` },
      { source: "/api/:path*", destination: `${apiOrigin}/api/:path*` },
    ];
  },
};

export default nextConfig;
