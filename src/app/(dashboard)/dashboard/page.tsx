import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
// @strip:tenant:start
import { TenantDashboardOverview } from "@/features/tenant/components/WorkspaceOnboardingCard";
// @strip:tenant:end

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Overview of your account and active workspace.",
};

function renderPrimaryOverview() {
  // @strip:tenant:start
  return <TenantDashboardOverview />;
  // @strip:tenant:fallback
  // return (
  //   <Card>
  //     <CardHeader>
  //       <CardTitle>
  //         <h2 className="text-base font-semibold">Application overview</h2>
  //       </CardTitle>
  //       <CardDescription>
  //         You are signed in and ready to build on the Next.js + Hono starter.
  //       </CardDescription>
  //     </CardHeader>
  //     <CardContent>
  //       <p className="text-sm text-muted-foreground">
  //         Your session is protected by Better Auth and typed Hono RPC routes.
  //         Add your domain modules under{" "}
  //         <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
  //           src/server/modules
  //         </code>{" "}
  //         and{" "}
  //         <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
  //           src/features
  //         </code>
  //         .
  //       </p>
  //     </CardContent>
  //   </Card>
  // );
  // @strip:tenant:end
}

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Manage your active workspace, access, and personal profile settings.
        </p>
      </div>

      {renderPrimaryOverview()}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Settings
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Account settings</span>
            </h2>
          </CardTitle>
          <CardDescription>
            Update your display name and profile avatar URL.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings">
              <span>Manage profile</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
