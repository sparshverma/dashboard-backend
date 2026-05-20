"use client";

import { ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ensureSessionProfile, hasIssuedSession } from "../lib/auth";

export function OnboardingAccessGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function checkAccess() {
      let session = await ensureSessionProfile();

      if (!session && hasIssuedSession()) {
        await new Promise((r) => setTimeout(r, 500));
        session = await ensureSessionProfile(true);
      }

      if (cancelled) return;

      if (!session) {
        if (hasIssuedSession()) {
          setReady(true);
          return;
        }
        router.replace("/");
        return;
      }

      setReady(true);
    }

    void checkAccess();

    return () => {
      cancelled = true;
    };
  }, [router]);

  if (!ready) {
    return (
      <section aria-busy="true" aria-label="Checking onboarding access">
        <div className="loading-skeleton">
          <div className="skeleton-block onboarding-skeleton-block" />
        </div>
      </section>
    );
  }

  return <>{children}</>;
}
