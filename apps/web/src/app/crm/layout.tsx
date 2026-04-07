import { ReactNode } from "react";
import { WorkspaceShell } from "../../components/WorkspaceShell";

export default function CrmLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell>{children}</WorkspaceShell>;
}