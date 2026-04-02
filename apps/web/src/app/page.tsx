import { DashboardShell } from "../components/DashboardShell";
import { AuthGate } from "../components/AuthGate";
import "./dashboard.css";

export default function HomePage() {
  return (
    <AuthGate>
      <DashboardShell />
    </AuthGate>
  );
}
