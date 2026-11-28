import type { Metadata } from "next";
import { MembersManager } from "@/features/tenant/components/MembersManager";
import { WorkspaceSettingsCard } from "@/features/tenant/components/WorkspaceSettingsCard";

export const metadata: Metadata = {
  title: "Workspace Members",
  description:
    "Manage workspace members, pending invitations, and workspace settings.",
};

export default function SettingsMembersPage() {
  return (
    <div className="space-y-6">
      <MembersManager />
      <WorkspaceSettingsCard />
    </div>
  );
}
