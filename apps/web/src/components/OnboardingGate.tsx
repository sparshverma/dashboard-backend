"use client";

import React, { ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { API_BASE, ensureSessionProfile, fetchWithAuth } from "../lib/auth";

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
        const session = await ensureSessionProfile();
        const tenantId = session?.tenantId;
        if (!tenantId) {
          setAllow(false);
          router.replace("/onboarding" as Route);
          return;
        }

        const res = await fetchWithAuth(`${API_BASE}/onboarding/status`, {}, tenantId);

        if (!res.ok) {
          if (!cancelled) {
            setAllow(false);
            router.replace("/onboarding" as Route);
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
          setAllow(false);
          router.replace("/onboarding" as Route);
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
