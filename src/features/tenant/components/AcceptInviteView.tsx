"use client";

import * as React from "react";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { authClient } from "@/features/auth/auth-client";
import { useMe } from "@/features/auth/hooks";
import {
  useAcceptInvitation,
  useInvitationPreview,
} from "@/features/tenant/hooks";
import { ApiClientError } from "@/lib/api-client";
import type { AuthUser } from "@/shared/types/auth";

interface AcceptInviteViewProps {
  token: string;
  initialUser?: AuthUser | null;
}

function formatExpiry(value: string | Date): string {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

/**
 * Interactive invitation preview & acceptance card handling unauthenticated
 * login/register redirects, email mismatches, expired/accepted states, and joining.
 */
export function AcceptInviteView({
  token,
  initialUser = null,
}: AcceptInviteViewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const previewQuery = useInvitationPreview(token);
  const acceptInvitation = useAcceptInvitation(token);
  const meQuery = useMe();

  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);

  if (previewQuery.isPending) {
    return (
      <Card>
        <CardHeader className="space-y-3">
          <Skeleton className="size-10 rounded-lg" />
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-64" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-16 w-full rounded-md" />
          <Skeleton className="h-10 w-full rounded-md" />
        </CardContent>
      </Card>
    );
  }

  if (previewQuery.isError || !previewQuery.data?.invitation) {
    const message =
      previewQuery.error instanceof ApiClientError
        ? previewQuery.error.message
        : "This invitation link is invalid or no longer available.";

    return (
      <Card>
        <CardHeader>
          <div className="mb-1 inline-flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <AlertCircle className="size-5" aria-hidden="true" />
          </div>
          <CardTitle>
            <h1 className="text-xl font-semibold">Invitation not found</h1>
          </CardTitle>
          <CardDescription>{message}</CardDescription>
        </CardHeader>
        <CardFooter className="gap-2">
          <Button asChild variant="outline">
            <Link href="/">Back home</Link>
          </Button>
          <Button asChild>
            <Link href="/dashboard">Go to Dashboard</Link>
          </Button>
        </CardFooter>
      </Card>
    );
  }

  const invitation = previewQuery.data.invitation;
  const currentUser =
    meQuery.data?.user ?? (meQuery.isError ? null : initialUser);

  const callbackPath = `/invite/${token}`;
  const loginHref = `/login?callbackUrl=${encodeURIComponent(callbackPath)}`;
  const registerHref = `/register?email=${encodeURIComponent(invitation.email)}&callbackUrl=${encodeURIComponent(callbackPath)}`;

  if (invitation.status === "accepted") {
    return (
      <Card>
        <CardHeader>
          <div className="mb-1 inline-flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <CheckCircle2 className="size-5" aria-hidden="true" />
          </div>
          <CardTitle>
            <h1 className="text-xl font-semibold">
              Invitation already accepted
            </h1>
          </CardTitle>
          <CardDescription>
            The invitation to{" "}
            <span className="font-medium text-foreground">
              {invitation.tenant.name}
            </span>{" "}
            has already been used.
          </CardDescription>
        </CardHeader>
        <CardFooter className="gap-2">
          {currentUser ? (
            <Button asChild>
              <Link href="/dashboard">
                <span>Open Dashboard</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          ) : (
            <Button asChild>
              <Link href="/login">Sign in</Link>
            </Button>
          )}
        </CardFooter>
      </Card>
    );
  }

  if (invitation.status === "expired") {
    return (
      <Card>
        <CardHeader>
          <div className="mb-1 inline-flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <Clock className="size-5" aria-hidden="true" />
          </div>
          <CardTitle>
            <h1 className="text-xl font-semibold">Invitation expired</h1>
          </CardTitle>
          <CardDescription>
            This invitation to join{" "}
            <span className="font-medium text-foreground">
              {invitation.tenant.name}
            </span>{" "}
            expired on {formatExpiry(invitation.expiresAt)}. Ask a workspace
            administrator to send a new invitation.
          </CardDescription>
        </CardHeader>
        <CardFooter className="gap-2">
          <Button asChild variant="outline">
            <Link href="/">Back home</Link>
          </Button>
          {currentUser ? (
            <Button asChild>
              <Link href="/dashboard">Go to Dashboard</Link>
            </Button>
          ) : null}
        </CardFooter>
      </Card>
    );
  }

  const emailMatches =
    currentUser !== null &&
    currentUser.email.trim().toLowerCase() ===
      invitation.email.trim().toLowerCase();

  async function handleAccept() {
    setAcceptError(null);
    try {
      const result = await acceptInvitation.mutateAsync();
      toast.success(`Joined workspace "${result.tenant.name}"`);
      router.push("/dashboard");
      router.refresh();
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to accept invitation. Please try again.";
      setAcceptError(message);
      toast.error(message);
    }
  }

  async function handleSignOutAndSwitch() {
    setIsSwitchingAccount(true);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        toast.error(error.message ?? "Unable to sign out");
        return;
      }
      queryClient.clear();
      router.push(loginHref);
      router.refresh();
    } catch {
      toast.error("Unable to sign out right now");
    } finally {
      setIsSwitchingAccount(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="mb-1 inline-flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Building2 className="size-5" aria-hidden="true" />
        </div>
        <CardTitle>
          <h1 className="text-xl font-semibold">
            Join {invitation.tenant.name}
          </h1>
        </CardTitle>
        <CardDescription>
          You&apos;ve been invited to collaborate in{" "}
          <span className="font-medium text-foreground">
            {invitation.tenant.name}
          </span>
          .
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="rounded-lg border bg-muted/40 p-3.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Workspace</span>
            <span className="font-medium text-foreground">
              {invitation.tenant.name}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Invited email</span>
            <Badge variant="outline">{invitation.email}</Badge>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Expires</span>
            <span className="text-foreground">
              {formatExpiry(invitation.expiresAt)}
            </span>
          </div>
        </div>

        {acceptError ? (
          <div
            role="alert"
            aria-live="polite"
            className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
          >
            <AlertCircle
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{acceptError}</span>
          </div>
        ) : null}

        {!currentUser ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Sign in or create an account using{" "}
              <span className="font-medium text-foreground">
                {invitation.email}
              </span>{" "}
              to accept this invitation.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button asChild>
                <Link href={loginHref}>Sign in to accept</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={registerHref}>Create account</Link>
              </Button>
            </div>
          </div>
        ) : !emailMatches ? (
          <div className="space-y-3">
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                You are signed in as{" "}
                <span className="font-medium">{currentUser.email}</span>, but
                this invitation is for{" "}
                <span className="font-medium">{invitation.email}</span>.
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={isSwitchingAccount}
                aria-busy={isSwitchingAccount}
                onClick={() => {
                  void handleSignOutAndSwitch();
                }}
              >
                {isSwitchingAccount ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Signing out...</span>
                  </>
                ) : (
                  <>
                    <LogOut className="size-4" aria-hidden="true" />
                    <span>Sign out &amp; switch account</span>
                  </>
                )}
              </Button>
              <Button asChild variant="outline">
                <Link href="/dashboard">Back to Dashboard</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Signed in as{" "}
              <span className="font-medium text-foreground">
                {currentUser.name}
              </span>{" "}
              ({currentUser.email}).
            </p>
            <Button
              type="button"
              className="w-full"
              disabled={acceptInvitation.isPending}
              aria-busy={acceptInvitation.isPending}
              onClick={() => {
                void handleAccept();
              }}
            >
              {acceptInvitation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Joining workspace...</span>
                </>
              ) : (
                <>
                  <span>Accept invitation</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </>
              )}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
