import { AuthGate } from "../../components/AuthGate";
import { OnboardingWelcome } from "../../components/OnboardingWelcome";
import "../dashboard.css";

export default function OnboardingPage() {
  return (
    <AuthGate>
      <main className="dashboard-main" id="main-content">
        <OnboardingWelcome />
      </main>
    </AuthGate>
  );
}
