import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getServerSession } from "@/features/auth/server";
import { AcceptInviteView } from "@/features/tenant/components/AcceptInviteView";

export const metadata: Metadata = {
  title: "Workspace Invitation",
  description: "Accept an invitation to join a workspace.",
};

function InviteSkeleton() {
  return (
    <Card>
      <CardHeader className="space-y-3">
        <Skeleton className="size-10 rounded-lg" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-64" />
      </CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-20 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
      </CardContent>
    </Card>
  );
}

async function InviteContent({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const [{ token }, session] = await Promise.all([params, getServerSession()]);
  return <AcceptInviteView token={token} initialUser={session?.user ?? null} />;
}

export default function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-muted/30 px-4 py-12">
      <div className="mb-6">
        <Link
          href="/"
          className="flex items-center gap-2 text-base font-semibold tracking-tight text-foreground"
        >
          <span className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
            NH
          </span>
          <span>Next Hono Starter</span>
        </Link>
      </div>
      <main className="w-full max-w-md">
        <Suspense fallback={<InviteSkeleton />}>
          <InviteContent params={params} />
        </Suspense>
      </main>
    </div>
  );
}
