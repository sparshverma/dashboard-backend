import { OnboardingAccessGate } from "../../../components/OnboardingAccessGate";
import { OnboardingShell } from "../../../components/OnboardingShell";
import { OnboardingWizard } from "../../../components/OnboardingWizard";
import "../../dashboard.css";

export default function OnboardingSetupPage() {
  return (
    <OnboardingAccessGate>
      <OnboardingShell>
        <OnboardingWizard />
      </OnboardingShell>
    </OnboardingAccessGate>
  );
}
