"use client";

import * as React from "react";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/features/auth/hooks";
// @strip:rbac:start
import { canAccess } from "@/features/rbac/can-access";
import { Can } from "@/features/rbac/components/Can";
// @strip:rbac:end
import { useDeleteTenant, useUpdateTenant } from "@/features/tenant/hooks";
import { ApiClientError } from "@/lib/api-client";
import { updateTenantSchema } from "@/shared/schemas/tenant.schema";

interface WorkspaceSettingsFormProps {
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
  // @strip:rbac:start
  isOwner: boolean;
  // @strip:rbac:end
  canUpdateTenant: boolean;
  canDeleteTenant: boolean;
}

function WorkspaceSettingsForm({
  tenant,
  // @strip:rbac:start
  isOwner,
  // @strip:rbac:end
  canUpdateTenant,
  canDeleteTenant,
}: WorkspaceSettingsFormProps) {
  const router = useRouter();
  const updateTenant = useUpdateTenant(tenant.id);
  const deleteTenant = useDeleteTenant(tenant.id);

  const nameId = useId();
  const slugId = useId();
  const nameErrorId = useId();
  const confirmDeleteId = useId();
  const confirmDeleteErrorId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const confirmDeleteInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(tenant.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [confirmFieldError, setConfirmFieldError] = useState<string | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleUpdateSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canUpdateTenant) {
      return;
    }

    setNameError(null);
    setFormError(null);

    const parsed = updateTenantSchema.safeParse({ name });
    if (!parsed.success) {
      setNameError(
        parsed.error.issues[0]?.message ?? "Workspace name is invalid",
      );
      nameInputRef.current?.focus();
      return;
    }

    try {
      const result = await updateTenant.mutateAsync(parsed.data);
      toast.success(`Renamed workspace to "${result.tenant.name}"`);
      router.refresh();
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to update workspace settings";
      setFormError(message);
      toast.error(message);
    }
  }

  async function handleDeleteConfirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canDeleteTenant) {
      return;
    }

    setConfirmFieldError(null);
    setDeleteError(null);

    if (confirmName.trim() !== tenant.name) {
      setConfirmFieldError(`Type "${tenant.name}" to confirm deletion.`);
      confirmDeleteInputRef.current?.focus();
      return;
    }

    try {
      await deleteTenant.mutateAsync();
      toast.success(`Deleted workspace "${tenant.name}"`);
      setDeleteOpen(false);
      setConfirmName("");
      setConfirmFieldError(null);
      router.push("/dashboard");
      router.refresh();
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to delete workspace";
      setDeleteError(message);
      toast.error(message);
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Workspace settings</h2>
          </CardTitle>
          <CardDescription>
            View and manage details for{" "}
            <span className="font-medium text-foreground">{tenant.name}</span>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form noValidate onSubmit={handleUpdateSubmit} className="space-y-4">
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
                minLength={2}
                maxLength={80}
                required
                disabled={!canUpdateTenant}
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? nameErrorId : undefined}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (nameError) {
                    setNameError(null);
                  }
                  if (formError) {
                    setFormError(null);
                  }
                }}
              />
              {nameError ? (
                <p id={nameErrorId} className="text-xs text-destructive">
                  {nameError}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor={slugId}>Workspace slug</Label>
              <Input
                id={slugId}
                name="slug"
                type="text"
                value={tenant.slug}
                disabled
                readOnly
                className="font-mono text-sm"
              />
            </div>

            {/* @strip:rbac:start */}
            <Can
              permission="tenant:update"
              allowWhenDisabled={isOwner}
              fallback={
                <p className="text-xs text-muted-foreground">
                  Only authorized workspace administrators can update workspace
                  settings.
                </p>
              }
            >
              <Button
                type="submit"
                disabled={updateTenant.isPending}
                aria-busy={updateTenant.isPending}
              >
                {updateTenant.isPending ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Saving...</span>
                  </>
                ) : (
                  "Save changes"
                )}
              </Button>
            </Can>
            {/* @strip:rbac:fallback */}
            {/*
            {canUpdateTenant ? (
              <Button
                type="submit"
                disabled={updateTenant.isPending}
                aria-busy={updateTenant.isPending}
              >
                {updateTenant.isPending ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Saving...</span>
                  </>
                ) : (
                  "Save changes"
                )}
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only authorized workspace administrators can update workspace
                settings.
              </p>
            )}
            */}
            {/* @strip:rbac:end */}
          </form>

          {/* @strip:rbac:start */}
          <Can permission="tenant:delete" allowWhenDisabled={isOwner}>
            <Separator />
            <div className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-destructive">
                  Danger zone
                </h3>
                <p className="text-xs text-muted-foreground">
                  Permanently delete this workspace, its memberships, and all
                  pending invitations.
                </p>
              </div>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setConfirmName("");
                  setConfirmFieldError(null);
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                <span>Delete workspace</span>
              </Button>
            </div>
          </Can>
          {/* @strip:rbac:fallback */}
          {/*
          {canDeleteTenant ? (
            <>
              <Separator />
              <div className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-destructive">
                    Danger zone
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Permanently delete this workspace, its memberships, and all
                    pending invitations.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setConfirmName("");
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  <span>Delete workspace</span>
                </Button>
              </div>
            </>
          ) : null}
          */}
          {/* @strip:rbac:end */}
        </CardContent>
      </Card>

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleteTenant.isPending) {
            setDeleteOpen(false);
            setConfirmName("");
            setConfirmFieldError(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete workspace?</DialogTitle>
            <DialogDescription>
              This action permanently deletes{" "}
              <span className="font-medium text-foreground">{tenant.name}</span>{" "}
              and removes access for all members.
            </DialogDescription>
          </DialogHeader>

          <form noValidate onSubmit={handleDeleteConfirm} className="space-y-4">
            {deleteError ? (
              <div
                role="alert"
                aria-live="polite"
                className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
              >
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{deleteError}</span>
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor={confirmDeleteId}>
                Type <span className="font-semibold">{tenant.name}</span> to
                confirm
              </Label>
              <Input
                ref={confirmDeleteInputRef}
                id={confirmDeleteId}
                name="confirmWorkspaceName"
                type="text"
                required
                aria-invalid={confirmFieldError ? true : undefined}
                aria-describedby={
                  confirmFieldError ? confirmDeleteErrorId : undefined
                }
                value={confirmName}
                onChange={(event) => {
                  setConfirmName(event.target.value);
                  if (confirmFieldError) {
                    setConfirmFieldError(null);
                  }
                  if (deleteError) {
                    setDeleteError(null);
                  }
                }}
              />
              {confirmFieldError ? (
                <p
                  id={confirmDeleteErrorId}
                  className="text-xs text-destructive"
                >
                  {confirmFieldError}
                </p>
              ) : null}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteOpen(false)}
                disabled={deleteTenant.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={deleteTenant.isPending}
                aria-busy={deleteTenant.isPending}
              >
                {deleteTenant.isPending ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Deleting...</span>
                  </>
                ) : (
                  "Delete workspace"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Active workspace settings card allowing authorized members to rename or
 * delete the workspace.
 */
export function WorkspaceSettingsCard() {
  const { data, isPending } = useMe();

  if (isPending) {
    return <Skeleton className="h-64 w-full rounded-xl" />;
  }

  const activeTenant = data?.activeTenant;
  const membership = data?.membership;

  if (!data || !activeTenant || !membership) {
    return null;
  }

  const isOwner = membership.role === "owner";

  // @strip:rbac:start
  const canUpdateTenant = data.rbacEnabled
    ? canAccess({
        rbacEnabled: data.rbacEnabled,
        permissions: data.permissions,
        required: "tenant:update",
        isOwner,
      })
    : isOwner;
  const canDeleteTenant = data.rbacEnabled
    ? canAccess({
        rbacEnabled: data.rbacEnabled,
        permissions: data.permissions,
        required: "tenant:delete",
        isOwner,
      })
    : isOwner;
  // @strip:rbac:fallback
  // const canUpdateTenant =
  //   isOwner || membership.role === "admin";
  // const canDeleteTenant = isOwner;
  // @strip:rbac:end

  return (
    <WorkspaceSettingsForm
      key={`${activeTenant.id}:${activeTenant.name}`}
      tenant={activeTenant}
      // @strip:rbac:start
      isOwner={isOwner}
      // @strip:rbac:end
      canUpdateTenant={canUpdateTenant}
      canDeleteTenant={canDeleteTenant}
    />
  );
}
