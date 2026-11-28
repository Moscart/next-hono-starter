"use client";

import * as React from "react";
import { useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Loader2,
  Plus,
  Users,
} from "lucide-react";
// @strip:rbac:start
import { ShieldCheck } from "lucide-react";
// @strip:rbac:end
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/features/auth/hooks";
import { useCreateTenant } from "@/features/tenant/hooks";
import { ApiClientError } from "@/lib/api-client";
import { createTenantSchema } from "@/shared/schemas/tenant.schema";
import { CreateTenantDialog } from "./CreateTenantDialog";

/**
 * Zero-tenant onboarding card allowing a newly registered user to create their
 * first workspace inline without automatic personal workspace creation.
 */
export function WorkspaceOnboardingCard() {
  const router = useRouter();
  const createTenant = useCreateTenant();
  const headingId = useId();
  const nameId = useId();
  const slugId = useId();
  const nameErrorId = useId();
  const slugHelpId = useId();
  const slugErrorId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const slugInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    slug?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);

  function validateSlugOnBlur() {
    const trimmed = slug.trim();
    if (!trimmed) {
      return;
    }
    const check = createTenantSchema.shape.slug.safeParse(trimmed);
    if (!check.success) {
      setFieldErrors((prev) => ({
        ...prev,
        slug: check.error.issues[0]?.message,
      }));
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = createTenantSchema.safeParse({
      name,
      slug: slug.trim() || undefined,
    });

    if (!parsed.success) {
      const nextErrors: { name?: string; slug?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "name" && !nextErrors.name) {
          nextErrors.name = issue.message;
        } else if (key === "slug" && !nextErrors.slug) {
          nextErrors.slug = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      if (nextErrors.name) {
        nameInputRef.current?.focus();
      } else if (nextErrors.slug) {
        slugInputRef.current?.focus();
      }
      return;
    }

    try {
      const result = await createTenant.mutateAsync(parsed.data);
      toast.success(`Workspace "${result.tenant.name}" created`);
      setName("");
      setSlug("");
      router.refresh();
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to create workspace. Please try again.";
      setFormError(message);
      toast.error(message);
    }
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <div className="mb-1 inline-flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Building2 className="size-5" aria-hidden="true" />
        </div>
        <CardTitle>
          <h2 id={headingId} className="text-lg font-semibold">
            Create your first workspace
          </h2>
        </CardTitle>
        <CardDescription>
          Workspaces organize your team members, invitations, and permissions.
          If you received an invitation link, open that link instead to join an
          existing workspace.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={handleSubmit}
          aria-labelledby={headingId}
          className="space-y-4"
        >
          {formError ? (
            <div
              role="alert"
              aria-live="polite"
              className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{formError}</span>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor={nameId}>Workspace name</Label>
            <Input
              ref={nameInputRef}
              id={nameId}
              name="name"
              type="text"
              placeholder="Acme Corp"
              minLength={2}
              maxLength={80}
              required
              aria-invalid={fieldErrors.name ? true : undefined}
              aria-describedby={fieldErrors.name ? nameErrorId : undefined}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (fieldErrors.name) {
                  setFieldErrors((prev) => ({ ...prev, name: undefined }));
                }
                if (formError) {
                  setFormError(null);
                }
              }}
            />
            {fieldErrors.name ? (
              <p id={nameErrorId} className="text-xs text-destructive">
                {fieldErrors.name}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor={slugId}>Workspace slug (optional)</Label>
            <Input
              ref={slugInputRef}
              id={slugId}
              name="slug"
              type="text"
              placeholder="acme-corp"
              maxLength={60}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              aria-invalid={fieldErrors.slug ? true : undefined}
              aria-describedby={fieldErrors.slug ? slugErrorId : slugHelpId}
              value={slug}
              onBlur={validateSlugOnBlur}
              onChange={(event) => {
                setSlug(event.target.value);
                if (fieldErrors.slug) {
                  setFieldErrors((prev) => ({ ...prev, slug: undefined }));
                }
                if (formError) {
                  setFormError(null);
                }
              }}
            />
            {fieldErrors.slug ? (
              <p id={slugErrorId} className="text-xs text-destructive">
                {fieldErrors.slug}
              </p>
            ) : (
              <p id={slugHelpId} className="text-xs text-muted-foreground">
                Lowercase letters, numbers, and hyphens. Leave blank to generate
                from the workspace name.
              </p>
            )}
          </div>

          <Button
            type="submit"
            disabled={createTenant.isPending}
            aria-busy={createTenant.isPending}
          >
            {createTenant.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Creating workspace...</span>
              </>
            ) : (
              <>
                <Plus className="size-4" aria-hidden="true" />
                <span>Create workspace</span>
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * Multi-tenant dashboard overview displaying onboarding when the user has 0
 * workspaces, or a summary of the active workspace otherwise.
 */
export function TenantDashboardOverview() {
  const { data, isPending, isError, error } = useMe();
  const [createOpen, setCreateOpen] = useState(false);

  if (isPending) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          {error instanceof Error
            ? error.message
            : "Unable to load workspace overview."}
        </span>
      </div>
    );
  }

  if (data.tenants.length === 0 || !data.activeTenant) {
    return <WorkspaceOnboardingCard />;
  }

  const { activeTenant, membership, tenants } = data;
  // @strip:rbac:start
  const rbacEnabled = data.rbacEnabled;
  const roles = data.roles;
  // @strip:rbac:end

  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle>
                  <h2 className="text-base font-semibold">
                    {activeTenant.name}
                  </h2>
                </CardTitle>
                <CardDescription className="font-mono text-xs">
                  /{activeTenant.slug}
                </CardDescription>
              </div>
              {membership ? (
                <Badge variant="secondary" className="capitalize">
                  {membership.role}
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              You currently belong to {tenants.length}{" "}
              {tenants.length === 1 ? "workspace" : "workspaces"}. Manage
              members, invitations, and workspace settings from your team
              console.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href="/settings/members">
                  <Users className="size-4" aria-hidden="true" />
                  <span>Members &amp; settings</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>New workspace</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* @strip:rbac:start */}
        {rbacEnabled ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <ShieldCheck
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>Roles &amp; Access</span>
                </h2>
              </CardTitle>
              <CardDescription>
                Your assigned roles in {activeTenant.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {membership?.role === "owner" ? (
                <p className="text-sm text-muted-foreground">
                  As the workspace owner, you have full administrative access
                  across all permissions.
                </p>
              ) : roles.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {roles.map((role) => (
                    <Badge key={role.id} variant="outline">
                      {role.name}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No custom RBAC roles assigned yet.
                </p>
              )}
              <Button asChild variant="outline" size="sm">
                <Link href="/settings/roles">
                  <span>Open Roles</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : null}
        {/* @strip:rbac:end */}
      </div>

      <CreateTenantDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}
