import { AuthGate } from "../../../components/AuthGate";
import { OnboardingWizard } from "../../../components/OnboardingWizard";
import "../../dashboard.css";

export default function OnboardingSetupPage() {
  return (
    <AuthGate>
      <main className="dashboard-main" id="main-content">
        <OnboardingWizard />
      </main>
    </AuthGate>
  );
}
