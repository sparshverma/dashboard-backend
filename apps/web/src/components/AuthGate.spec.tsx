import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGate } from "./AuthGate";

vi.mock("../lib/auth", () => ({
  API_BASE: "/api",
  clearSessionCache: vi.fn(),
  ensureSessionProfile: vi.fn(),
}));

describe("AuthGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders children when a session is present", async () => {
    const { ensureSessionProfile } = await import("../lib/auth");
    (ensureSessionProfile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      tenantId: "tenant-demo",
      email: "owner@example.com",
    });

    render(
      <AuthGate>
        <div>Dashboard child</div>
      </AuthGate>,
    );

    await waitFor(() => {
      expect(screen.getByText("Dashboard child")).toBeInTheDocument();
    });
  });

  it("shows the auth screen when no session is available", async () => {
    const { ensureSessionProfile } = await import("../lib/auth");
    (ensureSessionProfile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    render(
      <AuthGate>
        <div>Dashboard child</div>
      </AuthGate>,
    );

    await waitFor(() => {
      expect(screen.getByText("Sign in to your tenant workspace")).toBeInTheDocument();
    });
  });
});
