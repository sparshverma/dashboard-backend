import { OnboardingWelcome } from "../../components/OnboardingWelcome";
import { OnboardingAccessGate } from "../../components/OnboardingAccessGate";
import { OnboardingShell } from "../../components/OnboardingShell";
import "../dashboard.css";

export default function OnboardingPage() {
  return (
    <OnboardingAccessGate>
      <OnboardingShell>
        <OnboardingWelcome />
      </OnboardingShell>
    </OnboardingAccessGate>
  );
}
