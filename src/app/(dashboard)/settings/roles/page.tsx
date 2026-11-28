import type { Metadata } from "next";
import { RolesManager } from "@/features/rbac/components/RolesManager";

export const metadata: Metadata = {
  title: "Roles & Permissions",
  description: "Manage roles, permissions, and user role assignments.",
};

export default function SettingsRolesPage() {
  return <RolesManager />;
}
