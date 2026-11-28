import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { UserMenu } from "@/features/auth/components/UserMenu";
import { getServerSession } from "@/features/auth/server";
// @strip:tenant:start
import { TenantSwitcher } from "@/features/tenant/components/TenantSwitcher";
// @strip:tenant:end
import { DashboardNav } from "./_components/DashboardNav";

function DashboardNavFallback() {
  return (
    <div className="flex items-center gap-1" aria-hidden="true">
      <Skeleton className="h-9 w-28 rounded-md" />
      <Skeleton className="h-9 w-24 rounded-md" />
    </div>
  );
}

function DashboardContentSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    </div>
  );
}

async function DashboardAuthGate({ children }: { children: ReactNode }) {
  const session = await getServerSession();
  if (!session) {
    redirect("/login");
  }
  return <>{children}</>;
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:ring-2 focus:ring-ring"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <Link
              href="/dashboard"
              className="flex items-center gap-2 text-base font-semibold tracking-tight text-foreground"
            >
              <span className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
                NH
              </span>
              <span>Next Hono Starter</span>
            </Link>

            <Suspense fallback={<DashboardNavFallback />}>
              <DashboardNav />
            </Suspense>
          </div>

          <div className="flex items-center gap-2">
            {/* @strip:tenant:start */}
            <Suspense fallback={<Skeleton className="h-9 w-44 rounded-md" />}>
              <TenantSwitcher />
            </Suspense>
            {/* @strip:tenant:end */}
            <Suspense fallback={<Skeleton className="h-9 w-28 rounded-md" />}>
              <UserMenu />
            </Suspense>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none sm:px-6"
      >
        <Suspense fallback={<DashboardContentSkeleton />}>
          <DashboardAuthGate>{children}</DashboardAuthGate>
        </Suspense>
      </main>
    </div>
  );
}
