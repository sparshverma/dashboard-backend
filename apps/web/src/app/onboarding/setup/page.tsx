import { Suspense } from "react";
import { OnboardingAccessGate } from "../../../components/OnboardingAccessGate";
import { OnboardingShell } from "../../../components/OnboardingShell";
import { OnboardingWizard } from "../../../components/OnboardingWizard";
import "../../dashboard.css";

export default function OnboardingSetupPage() {
  return (
    <OnboardingAccessGate>
      <OnboardingShell>
        <Suspense fallback={
          <section aria-busy="true" aria-label="Loading onboarding wizard">
            <div className="loading-skeleton">
              <div className="skeleton-block onboarding-skeleton-block-large" />
            </div>
          </section>
        }>
          <OnboardingWizard />
        </Suspense>
      </OnboardingShell>
    </OnboardingAccessGate>
  );
}
