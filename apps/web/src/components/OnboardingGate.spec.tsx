import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingGate } from "./OnboardingGate";

const replaceMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}));

vi.mock("../lib/auth", () => ({
  API_BASE: "/api",
  ensureSessionProfile: vi.fn(),
  fetchWithAuth: vi.fn(),
}));

describe("OnboardingGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows access when onboarding is completed", async () => {
    const { ensureSessionProfile, fetchWithAuth } = await import("../lib/auth");
    (ensureSessionProfile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      tenantId: "tenant-demo",
      email: "owner@example.com",
    });
    (fetchWithAuth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ status: "completed" }),
    });

    render(
      <OnboardingGate>
        <div>Dashboard child</div>
      </OnboardingGate>,
    );

    await waitFor(() => {
      expect(screen.getByText("Dashboard child")).toBeInTheDocument();
    });
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("redirects to onboarding when setup has not started", async () => {
    const { ensureSessionProfile, fetchWithAuth } = await import("../lib/auth");
    (ensureSessionProfile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      tenantId: "tenant-demo",
      email: "owner@example.com",
    });
    (fetchWithAuth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ status: "not_started" }),
    });

    render(
      <OnboardingGate>
        <div>Dashboard child</div>
      </OnboardingGate>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/onboarding");
    });
    expect(screen.getByText("Redirecting to onboarding...")).toBeInTheDocument();
    expect(fetchWithAuth).toHaveBeenCalledWith("/api/onboarding/status", {}, "tenant-demo");
  });

  it("redirects to onboarding when setup is already in progress", async () => {
    const { ensureSessionProfile, fetchWithAuth } = await import("../lib/auth");
    (ensureSessionProfile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      tenantId: "tenant-demo",
      email: "owner@example.com",
    });
    (fetchWithAuth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ status: "in_progress" }),
    });

    render(
      <OnboardingGate>
        <div>Dashboard child</div>
      </OnboardingGate>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/onboarding");
    });
    expect(fetchWithAuth).toHaveBeenCalledWith("/api/onboarding/status", {}, "tenant-demo");
  });

  it("redirects to onboarding when the session has no tenant", async () => {
    const { ensureSessionProfile } = await import("../lib/auth");
    (ensureSessionProfile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      email: "owner@example.com",
    });

    render(
      <OnboardingGate>
        <div>Dashboard child</div>
      </OnboardingGate>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/onboarding");
    });
  });
});
