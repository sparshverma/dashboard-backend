import { DashboardShell } from "../components/DashboardShell";
import { AuthGate } from "../components/AuthGate";
import { OnboardingGate } from "../components/OnboardingGate";

export default function HomePage() {
  return (
    <AuthGate>
      <OnboardingGate>
        <DashboardShell />
      </OnboardingGate>
    </AuthGate>
  );
}
