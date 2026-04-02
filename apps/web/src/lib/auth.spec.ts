import { describe, expect, it } from "vitest";
import { authHeaders } from "./auth";

describe("authHeaders", () => {
  it("returns tenant header even without token", () => {
    const headers = authHeaders("tenant-demo");
    expect(headers["x-tenant-id"]).toBe("tenant-demo");
  });
});
