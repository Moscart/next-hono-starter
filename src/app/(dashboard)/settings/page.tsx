import type { Metadata } from "next";
import { ProfileForm } from "@/features/auth/components/ProfileForm";

export const metadata: Metadata = {
  title: "Profile Settings",
  description: "Manage your display name and profile avatar.",
};

export default function SettingsProfilePage() {
  return <ProfileForm />;
}
