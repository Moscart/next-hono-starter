"use client";

import * as React from "react";
import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useDeleteRole,
  usePermissions,
  useRoles,
  type RbacRoleItem,
} from "@/features/rbac/hooks";
import { ApiClientError } from "@/lib/api-client";
import { PERMISSIONS } from "@/shared/permissions";
import { AssignmentsTab } from "./AssignmentsTab";
import { Can } from "./Can";
import { RoleFormDialog } from "./RoleFormDialog";

const MAX_VISIBLE_PERMISSIONS = 4;

/**
 * Unified Hybrid RBAC management UI containing Tab 1 (Roles & Permissions CRUD)
 * and Tab 2 (Role Assignments), plus a clear disabled notice when
 * `RBAC_ENABLED=false`.
 */
export function RolesManager() {
  const {
    data: me,
    isPending: mePending,
    isError: meIsError,
    error: meError,
    rbacEnabled,
    permissions,
    isOwner,
    can,
  } = usePermissions();

  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RbacRoleItem | null>(null);
  const [roleToDelete, setRoleToDelete] = useState<RbacRoleItem | null>(null);

  const canReadRoles = rbacEnabled && can("role:read", false);
  const canManageRoles = rbacEnabled && can("role:manage", false);

  const rolesQuery = useRoles(canReadRoles);
  const deleteRole = useDeleteRole();

  if (mePending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72 rounded-lg" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (meIsError || !me) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          {meError instanceof Error
            ? meError.message
            : "Unable to load access control settings."}
        </span>
      </div>
    );
  }

  if (!rbacEnabled) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <ShieldAlert
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Hybrid RBAC is disabled</span>
            </h2>
          </CardTitle>
          <CardDescription>
            Role and permission management is turned off because{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
              RBAC_ENABLED=false
            </code>{" "}
            is active in this environment.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          {/* @strip:tenant:start */}
          <p>
            While RBAC is disabled, workspace member reads remain available to
            workspace members and administrative mutations fall back to
            workspace owners only.
          </p>
          {/* @strip:tenant:fallback */}
          {/*
          <p>
            While RBAC is disabled, protected global routes pass through without
            custom role enforcement.
          </p>
          */}
          {/* @strip:tenant:end */}
          <p>
            To manage custom roles and assignments, remove{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
              RBAC_ENABLED=false
            </code>{" "}
            or set it to{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
              true
            </code>{" "}
            in your environment configuration.
          </p>
          <div>
            <Button asChild variant="outline" size="sm">
              <Link href="/settings">Back to Settings</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // @strip:tenant:start
  if (me.tenants.length === 0 || !me.activeTenant) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Roles &amp; Permissions</h2>
          </CardTitle>
          <CardDescription>
            Create or join a workspace first to manage workspace roles and
            assignments.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard">Go to Dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  // @strip:tenant:end

  async function handleConfirmDeleteRole() {
    if (!roleToDelete || roleToDelete.isSystem) {
      return;
    }

    try {
      await deleteRole.mutateAsync(roleToDelete.id);
      toast.success(`Deleted role "${roleToDelete.name}"`);
      setRoleToDelete(null);
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to delete role.";
      toast.error(message);
    }
  }

  const roles = rolesQuery.data?.roles ?? [];

  return (
    <div className="space-y-6">
      <Tabs defaultValue="roles" className="space-y-4">
        <TabsList aria-label="Role management sections">
          <TabsTrigger value="roles">
            <ShieldCheck className="size-4" aria-hidden="true" />
            <span>Roles &amp; Permissions</span>
          </TabsTrigger>
          <TabsTrigger value="assignments">
            <Users className="size-4" aria-hidden="true" />
            <span>Role Assignments</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="roles">
          {!canReadRoles ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2 className="text-base font-semibold">
                    Roles &amp; Permissions
                  </h2>
                </CardTitle>
                <CardDescription>
                  You do not have permission to view roles and permissions.
                </CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <CardTitle>
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <KeyRound
                        className="size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>Roles &amp; Permissions</span>
                      {!rolesQuery.isPending ? (
                        <Badge variant="secondary">{roles.length}</Badge>
                      ) : null}
                    </h2>
                  </CardTitle>
                  <CardDescription>
                    {/* @strip:tenant:start */}
                    Define roles and permission sets for{" "}
                    <span className="font-medium text-foreground">
                      {me.activeTenant.name}
                    </span>
                    . System roles cannot be deleted.
                    {/* @strip:tenant:fallback */}
                    {/* Define global roles and permission sets. System roles cannot be deleted. */}
                    {/* @strip:tenant:end */}
                  </CardDescription>
                </div>

                <Can permission="role:manage" allowWhenDisabled={false}>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setEditingRole(null);
                      setRoleDialogOpen(true);
                    }}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    <span>Create role</span>
                  </Button>
                </Can>
              </CardHeader>

              <CardContent>
                {rolesQuery.isPending ? (
                  <div className="space-y-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                ) : rolesQuery.isError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
                  >
                    <AlertCircle
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      {rolesQuery.error instanceof Error
                        ? rolesQuery.error.message
                        : "Unable to load roles."}
                    </span>
                  </div>
                ) : roles.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No roles configured yet.
                  </p>
                ) : (
                  <Table aria-label="Roles and permissions">
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col">Role</TableHead>
                        <TableHead scope="col">Type</TableHead>
                        <TableHead scope="col">Permissions</TableHead>
                        {canManageRoles ? (
                          <TableHead scope="col" className="text-right">
                            Actions
                          </TableHead>
                        ) : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {roles.map((role) => {
                        const visiblePerms = role.permissions.slice(
                          0,
                          MAX_VISIBLE_PERMISSIONS,
                        );
                        const remainingCount =
                          role.permissions.length - visiblePerms.length;

                        return (
                          <TableRow key={role.id}>
                            <th
                              scope="row"
                              className="border-b border-border p-3 text-left align-middle font-normal"
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium text-foreground">
                                    {role.name}
                                  </span>
                                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                                    {role.slug}
                                  </code>
                                </div>
                                {role.description ? (
                                  <p className="max-w-xs text-xs text-muted-foreground">
                                    {role.description}
                                  </p>
                                ) : null}
                              </div>
                            </th>
                            <TableCell>
                              <Badge
                                variant={
                                  role.isSystem ? "secondary" : "outline"
                                }
                              >
                                {role.isSystem ? "System" : "Custom"}
                              </Badge>
                            </TableCell>
                            <TableCell className="whitespace-normal">
                              {role.permissions.length === 0 ? (
                                <span className="text-xs text-muted-foreground">
                                  No permissions
                                </span>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {visiblePerms.map((perm) => (
                                    <Badge key={perm} variant="outline">
                                      {PERMISSIONS[perm]?.label ?? perm}
                                    </Badge>
                                  ))}
                                  {remainingCount > 0 ? (
                                    <Badge variant="secondary">
                                      +{remainingCount} more
                                    </Badge>
                                  ) : null}
                                </div>
                              )}
                            </TableCell>
                            {canManageRoles ? (
                              <TableCell className="text-right">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      setEditingRole(role);
                                      setRoleDialogOpen(true);
                                    }}
                                  >
                                    <Pencil
                                      className="size-4"
                                      aria-hidden="true"
                                    />
                                    <span>Edit</span>
                                    <span className="sr-only">
                                      {" "}
                                      {role.name}
                                    </span>
                                  </Button>

                                  {!role.isSystem ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                      onClick={() => setRoleToDelete(role)}
                                    >
                                      <Trash2
                                        className="size-4"
                                        aria-hidden="true"
                                      />
                                      <span>Delete</span>
                                      <span className="sr-only">
                                        {" "}
                                        {role.name}
                                      </span>
                                    </Button>
                                  ) : null}
                                </div>
                              </TableCell>
                            ) : null}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="assignments">
          <AssignmentsTab />
        </TabsContent>
      </Tabs>

      <Can permission="role:manage" allowWhenDisabled={false}>
        <RoleFormDialog
          open={roleDialogOpen}
          onOpenChange={(open) => {
            setRoleDialogOpen(open);
            if (!open) {
              setEditingRole(null);
            }
          }}
          role={editingRole}
          heldPermissions={permissions}
          isOwner={isOwner}
        />
      </Can>

      <Dialog
        open={Boolean(roleToDelete)}
        onOpenChange={(open) => {
          if (!open && !deleteRole.isPending) {
            setRoleToDelete(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete role?</DialogTitle>
            <DialogDescription>
              {roleToDelete ? (
                <>
                  Deleting{" "}
                  <span className="font-medium text-foreground">
                    {roleToDelete.name}
                  </span>{" "}
                  will remove it from all assigned users immediately. This
                  action cannot be undone.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus
              onClick={() => setRoleToDelete(null)}
              disabled={deleteRole.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteRole.isPending}
              aria-busy={deleteRole.isPending}
              onClick={() => {
                void handleConfirmDeleteRole();
              }}
            >
              {deleteRole.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Deleting...</span>
                </>
              ) : (
                "Delete role"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
