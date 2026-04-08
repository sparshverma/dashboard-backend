"use client";

import { AuthGate } from "../../components/AuthGate";
import { ProfileWorkspace } from "../../components/ProfileWorkspace";

export default function BillingPage() {
  return (
    <AuthGate>
      <ProfileWorkspace />
    </AuthGate>
  );
}
