import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardShell } from "./DashboardShell";

vi.mock("./TaskList", () => ({
  TaskList: () => <div>Task list mock</div>,
}));

vi.mock("chart.js", () => ({
  ArcElement: {},
  BarElement: {},
  CategoryScale: {},
  Chart: { register: vi.fn() },
  Legend: {},
  LinearScale: {},
  LineElement: {},
  PointElement: {},
  Tooltip: {},
}));

vi.mock("react-chartjs-2", () => ({
  Bar: () => <div>Bar chart</div>,
  Doughnut: () => <div>Doughnut chart</div>,
  Line: () => <div>Line chart</div>,
}));

vi.mock("../lib/auth", () => ({
  API_BASE: "/api",
  clearSessionCache: vi.fn(),
  fetchWithAuth: vi.fn(),
}));

describe("DashboardShell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows loading state while dashboard data loads", async () => {
    const { fetchWithAuth } = await import("../lib/auth");
    (fetchWithAuth as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({ ok: true, json: async () => ({ topLeads: [], topApplicants: [] }) });
          }, 30);
        }),
    );

    render(<DashboardShell />);
    expect(screen.getByLabelText("Loading dashboard data")).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchWithAuth).toHaveBeenCalled();
    });
  });

  it("shows error state when dashboard requests fail", async () => {
    const { fetchWithAuth } = await import("../lib/auth");
    (fetchWithAuth as any).mockResolvedValue({ ok: false, json: async () => ({}) });

    render(<DashboardShell />);

    await waitFor(() => {
      expect(screen.getByText("Dashboard Error")).toBeInTheDocument();
    });
  });
});
