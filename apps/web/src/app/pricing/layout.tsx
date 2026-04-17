import { ReactNode } from "react";
import { WorkspaceShell } from "../../components/WorkspaceShell";

export default function PricingLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell>{children}</WorkspaceShell>;
}
