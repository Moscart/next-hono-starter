"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { User } from "lucide-react";
// @strip:tenant:start
import { Users } from "lucide-react";
// @strip:tenant:end
// @strip:rbac:start
import { ShieldCheck } from "lucide-react";
import { useMe } from "@/features/auth/hooks";
// @strip:rbac:end
import { cn } from "@/lib/utils";

const NAV_LINK_BASE =
  "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const NAV_LINK_ACTIVE =
  "bg-accent font-semibold text-accent-foreground ring-1 ring-border";
const NAV_LINK_INACTIVE =
  "font-medium text-muted-foreground hover:bg-accent/50 hover:text-foreground";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // @strip:rbac:start
  const meQuery = useMe();
  const showRolesLink = meQuery.data?.rbacEnabled !== false;
  // @strip:rbac:end

  const isProfileActive = pathname === "/settings";
  // @strip:tenant:start
  const isMembersActive = pathname.startsWith("/settings/members");
  // @strip:tenant:end
  // @strip:rbac:start
  const isRolesActive = pathname.startsWith("/settings/roles");
  // @strip:rbac:end

  return (
    <div className="space-y-6">
      <div className="space-y-1 border-b pb-5">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Manage your personal profile and configuration.
        </p>
      </div>

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav
          aria-label="Settings"
          className="flex flex-row gap-1 overflow-x-auto pb-1 md:w-56 md:shrink-0 md:flex-col md:pb-0"
        >
          <Link
            href="/settings"
            aria-current={isProfileActive ? "page" : undefined}
            className={cn(
              NAV_LINK_BASE,
              isProfileActive ? NAV_LINK_ACTIVE : NAV_LINK_INACTIVE,
            )}
          >
            <User className="size-4" aria-hidden="true" />
            <span>Profile</span>
          </Link>

          {/* @strip:tenant:start */}
          <Link
            href="/settings/members"
            aria-current={isMembersActive ? "page" : undefined}
            className={cn(
              NAV_LINK_BASE,
              isMembersActive ? NAV_LINK_ACTIVE : NAV_LINK_INACTIVE,
            )}
          >
            <Users className="size-4" aria-hidden="true" />
            <span>Members</span>
          </Link>
          {/* @strip:tenant:end */}

          {/* @strip:rbac:start */}
          {showRolesLink ? (
            <Link
              href="/settings/roles"
              aria-current={isRolesActive ? "page" : undefined}
              className={cn(
                NAV_LINK_BASE,
                isRolesActive ? NAV_LINK_ACTIVE : NAV_LINK_INACTIVE,
              )}
            >
              <ShieldCheck className="size-4" aria-hidden="true" />
              <span>Roles</span>
            </Link>
          ) : null}
          {/* @strip:rbac:end */}
        </nav>

        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
