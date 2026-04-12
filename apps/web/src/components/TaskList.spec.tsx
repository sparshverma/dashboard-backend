import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskList } from "./TaskList";

vi.mock("../lib/auth", () => ({
  API_BASE: "/api",
  fetchWithAuth: vi.fn(),
}));

describe("TaskList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows loading state while tasks are loading", async () => {
    const { fetchWithAuth } = await import("../lib/auth");
    (fetchWithAuth as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({ ok: true, json: async () => [] });
          }, 30);
        }),
    );

    render(<TaskList />);
    expect(screen.getByText("Loading tasks...")).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchWithAuth).toHaveBeenCalled();
    });
  });

  it("shows error state when load fails", async () => {
    const { fetchWithAuth } = await import("../lib/auth");
    (fetchWithAuth as any).mockResolvedValue({ ok: false, json: async () => [] });

    render(<TaskList />);

    await waitFor(() => {
      expect(screen.getByText(/Task error:/)).toBeInTheDocument();
    });
  });
});
