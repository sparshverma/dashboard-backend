import { describe, expect, it } from "vitest";
// @ts-expect-error Vitest imports the runtime Next config file directly for config coverage.
import { assertProductionApiOrigin, buildApiRewrites, normalizeApiOrigin, resolveApiOrigin } from "../next.config.mjs";

describe("next.config", () => {
  it("normalizes API origins with or without a trailing /api segment", () => {
    expect(normalizeApiOrigin("https://api.example.com/api")).toBe("https://api.example.com");
    expect(normalizeApiOrigin("https://api.example.com/")).toBe("https://api.example.com");
  });

  it("builds API rewrites only when an origin is available", () => {
    expect(buildApiRewrites(null)).toEqual([]);
    expect(buildApiRewrites("https://api.example.com")).toEqual([
      { source: "/api", destination: "https://api.example.com/api" },
      { source: "/api/:path*", destination: "https://api.example.com/api/:path*" },
    ]);
  });

  it("requires NEXT_PUBLIC_API_URL for production builds", () => {
    expect(() => assertProductionApiOrigin(null, { NODE_ENV: "production" })).toThrow(
      /NEXT_PUBLIC_API_URL must be set/,
    );
    expect(resolveApiOrigin({ NEXT_PUBLIC_API_URL: "https://api.example.com/api" })).toBe("https://api.example.com");
  });
});
