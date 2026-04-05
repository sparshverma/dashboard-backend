"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { fetchWithAuth } from "../lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000";
const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

type MeResponse = {
  fullName?: string;
};

export function OnboardingWelcome() {
  const router = useRouter();
  const [fullName, setFullName] = useState("User");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadName() {
      try {
        const res = await fetchWithAuth(`${API_BASE}/api/auth/me`, {}, TENANT);
        if (!res.ok) return;

        const data = (await res.json()) as MeResponse;
        if (cancelled) return;
        if (data.fullName && data.fullName.trim().length > 0) {
          setFullName(data.fullName.trim());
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
