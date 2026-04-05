"use client";

import { ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { fetchWithAuth } from "../lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000";
const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

type OnboardingStatus = {
  status: "not_started" | "in_progress" | "completed";
};

export function OnboardingGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [allow, setAllow] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function checkOnboarding() {
      try {
        const res = await fetchWithAuth(`${API_BASE}/api/onboarding/status`, {}, TENANT);

        if (!res.ok) {
          if (!cancelled) {
            // Fail open to avoid blocking existing users if onboarding backend is unavailable.
            setAllow(true);
          }
          return;
        }

        const data = (await res.json()) as OnboardingStatus;
        if (cancelled) return;

        if (data.status === "completed") {
          setAllow(true);
        } else {
          setAllow(false);
          router.replace("/onboarding" as Route);
        }
      } catch {
        if (!cancelled) {
          // Fail open for transient API failures.
          setAllow(true);
        }
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    }

    void checkOnboarding();

    return () => {
      cancelled = true;
    };
  }, [router]);

  if (checking) {
    return (
      <section aria-busy="true" aria-label="Checking onboarding status">
        <div className="loading-skeleton">
          <div className="skeleton-block onboarding-skeleton-block" />
        </div>
      </section>
    );
  }

  if (!allow) {
    return (
      <section className="card" aria-live="polite">
        <h2>Redirecting to onboarding...</h2>
        <p>Please complete setup before opening the dashboard.</p>
      </section>
    );
  }

  return <>{children}</>;
}
