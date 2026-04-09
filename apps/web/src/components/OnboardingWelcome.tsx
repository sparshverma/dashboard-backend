"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { ensureSessionProfile } from "../lib/auth";

export function OnboardingWelcome() {
  const router = useRouter();
  const [fullName, setFullName] = useState("User");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadName() {
      try {
        const session = await ensureSessionProfile();
        if (cancelled) return;
        if (session?.fullName && session.fullName.trim().length > 0) {
          setFullName(session.fullName.trim());
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadName();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="onboarding-page-stack" aria-label="Onboarding welcome">
      <article className="card onboarding-welcome-card">
        <p className="onboarding-chip">New Workspace Setup</p>
        <h1>{loading ? "Greetings..." : `Greetings, ${fullName}`}</h1>
        <p>
          We will configure your workspace with only the required information so your selected plugins work from day one.
        </p>

        <button
          type="button"
          className="onboarding-btn-primary onboarding-welcome-cta"
          onClick={() => router.push("/onboarding/setup" as Route)}
        >
          Let&apos;s get started
        </button>
      </article>
    </section>
  );
}
