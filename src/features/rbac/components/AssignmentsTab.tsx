"use client";

import * as React from "react";
import { useId, useState } from "react";
import { AlertCircle, Loader2, Lock, Shield, Users } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useAssignUserRoles,
  usePermissions,
  useRoleAssignments,
  useRoles,
  type RbacAssignmentItem,
  type RbacRoleItem,
} from "@/features/rbac/hooks";
import { ApiClientError } from "@/lib/api-client";
import type { Permission } from "@/shared/permissions";

function getUserInitials(name: string, email: string): string {
  const source = name.trim() || email.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || "U";
}

interface AssignRolesContentProps {
  assignment: RbacAssignmentItem;
  roles: RbacRoleItem[];
  rolesLoading: boolean;
  rolesError: Error | null;
  heldPermissions: readonly Permission[];
  isOwner: boolean;
  onClose: () => void;
}

function AssignRolesContent({
  assignment,
  roles,
  rolesLoading,
  rolesError,
  heldPermissions,
  isOwner,
  onClose,
}: AssignRolesContentProps) {
  const assignUserRoles = useAssignUserRoles();
  const formId = useId();
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>(() =>
    assignment.roles.map((role) => role.id),
  );
  const [formError, setFormError] = useState<string | null>(null);

  const heldSet = new Set(heldPermissions);

  function canGrantRole(role: RbacRoleItem): boolean {
    if (isOwner) {
      return true;
    }
    return role.permissions.every((permission) => heldSet.has(permission));
  }

  const hasRestrictedRoles = !isOwner && roles.some((r) => !canGrantRole(r));

  function toggleRole(roleId: string, checked: boolean) {
    setSelectedRoleIds((prev) => {
      if (checked) {
        return prev.includes(roleId) ? prev : [...prev, roleId];
      }
      return prev.filter((id) => id !== roleId);
    });
    if (formError) {
      setFormError(null);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    try {
      await assignUserRoles.mutateAsync({
        userId: assignment.user.id,
        roleIds: selectedRoleIds,
      });
      toast.success(`Updated roles for ${assignment.user.name}`);
      onClose();
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to update user role assignments.";
      setFormError(message);
      toast.error(message);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {formError ? (
        <div
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      {rolesLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : rolesError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {rolesError.message ||
              "Unable to load available roles (requires role:read permission)."}
          </span>
        </div>
      ) : roles.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No roles are available to assign.
        </p>
      ) : (
        <div className="space-y-3">
          {hasRestrictedRoles ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Roles containing permissions you do not hold cannot be assigned.
              </span>
            </p>
          ) : null}

          <fieldset className="max-h-72 space-y-2 overflow-y-auto pr-1">
            <legend className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Available roles
            </legend>

            {roles.map((role) => {
              const checkboxId = `${formId}-role-${role.id}`;
              const descId = `${formId}-role-desc-${role.id}`;
              const isChecked = selectedRoleIds.includes(role.id);
              const isDisabled = !canGrantRole(role);

              return (
                <div
                  key={role.id}
                  className="flex items-start gap-3 rounded-md border p-3 transition-colors has-[:disabled]:opacity-60"
                >
                  <Checkbox
                    id={checkboxId}
                    checked={isChecked}
                    disabled={isDisabled}
                    aria-describedby={descId}
                    className="mt-0.5"
                    onCheckedChange={(checked) => {
                      toggleRole(role.id, checked === true);
                    }}
                  />
                  <Label
                    htmlFor={checkboxId}
                    className="flex min-h-11 flex-1 cursor-pointer flex-col items-start justify-center gap-1 leading-snug"
                  >
                    <span className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                      <span>{role.name}</span>
                      <Badge
                        variant={role.isSystem ? "secondary" : "outline"}
                        className="text-[11px]"
                      >
                        {role.isSystem ? "System" : "Custom"}
                      </Badge>
                      <span className="text-xs font-normal text-muted-foreground">
                        {role.permissions.length} permission
                        {role.permissions.length === 1 ? "" : "s"}
                      </span>
                      {isDisabled ? (
                        <span className="text-[11px] font-normal text-muted-foreground">
                          (Exceeds your permissions)
                        </span>
                      ) : null}
                    </span>
                    <span
                      id={descId}
                      className="text-xs font-normal text-muted-foreground"
                    >
                      {role.description || `Slug: ${role.slug}`}
                    </span>
                  </Label>
                </div>
              );
            })}
          </fieldset>
        </div>
      )}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={assignUserRoles.isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            assignUserRoles.isPending || rolesLoading || Boolean(rolesError)
          }
          aria-busy={assignUserRoles.isPending}
        >
          {assignUserRoles.isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Saving...</span>
            </>
          ) : (
            "Save roles"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Role assignments table and assignment modal supporting both Mode 1
 * (workspace-scoped members) and Mode 3 (global users).
 */
export function AssignmentsTab() {
  const { data: me, permissions, isOwner, rbacEnabled, can } = usePermissions();

  const canReadUsers = rbacEnabled && can("user:read", false);
  const canAssignRoles = rbacEnabled && can("user_role:assign", false);
  const canReadRoles = rbacEnabled && can("role:read", false);

  const assignmentsQuery = useRoleAssignments(canReadUsers);
  const rolesQuery = useRoles(canReadUsers && (canAssignRoles || canReadRoles));

  const [editingAssignment, setEditingAssignment] =
    useState<RbacAssignmentItem | null>(null);

  if (!canReadUsers) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Role Assignments</h2>
          </CardTitle>
          <CardDescription>
            You do not have permission to view user role assignments.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const assignments = assignmentsQuery.data?.assignments ?? [];
  const availableRoles = rolesQuery.data?.roles ?? [];

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Users
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Role Assignments</span>
              {!assignmentsQuery.isPending ? (
                <Badge variant="secondary">{assignments.length}</Badge>
              ) : null}
            </h2>
          </CardTitle>
          <CardDescription>
            {/* @strip:tenant:start */}
            <span>
              Assign RBAC roles to members of{" "}
              <span className="font-medium text-foreground">
                {me?.activeTenant?.name ?? "the active workspace"}
              </span>
              .
            </span>
            {/* @strip:tenant:fallback */}
            {/*
            <span>
              Assign global RBAC roles to users in this application.
            </span>
            */}
            {/* @strip:tenant:end */}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {assignmentsQuery.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : assignmentsQuery.isError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                {assignmentsQuery.error instanceof Error
                  ? assignmentsQuery.error.message
                  : "Unable to load role assignments."}
              </span>
            </div>
          ) : assignments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No users found for role assignment.
            </p>
          ) : (
            <Table aria-label="User role assignments">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">User</TableHead>
                  {/* @strip:tenant:start */}
                  <TableHead scope="col">Workspace role</TableHead>
                  {/* @strip:tenant:end */}
                  <TableHead scope="col">Assigned roles</TableHead>
                  {canAssignRoles ? (
                    <TableHead scope="col" className="text-right">
                      Actions
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {assignments.map((assignment) => {
                  const isCurrentUser = assignment.user.id === me?.user.id;
                  return (
                    <TableRow key={assignment.user.id}>
                      <th
                        scope="row"
                        className="border-b border-border p-3 text-left align-middle font-normal whitespace-nowrap"
                      >
                        <div className="flex items-center gap-3">
                          <Avatar className="size-8">
                            <AvatarImage
                              src={assignment.user.image ?? undefined}
                              alt={assignment.user.name}
                            />
                            <AvatarFallback>
                              {getUserInitials(
                                assignment.user.name,
                                assignment.user.email,
                              )}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-medium text-foreground">
                                {assignment.user.name}
                              </span>
                              {isCurrentUser ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px]"
                                >
                                  You
                                </Badge>
                              ) : null}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {assignment.user.email}
                            </p>
                          </div>
                        </div>
                      </th>
                      {/* @strip:tenant:start */}
                      <TableCell>
                        <Badge
                          variant={
                            assignment.membershipRole === "owner"
                              ? "default"
                              : "secondary"
                          }
                          className="capitalize"
                        >
                          {assignment.membershipRole}
                        </Badge>
                      </TableCell>
                      {/* @strip:tenant:end */}
                      <TableCell className="whitespace-normal">
                        {assignment.roles.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {assignment.roles.map((role) => (
                              <Badge key={role.id} variant="outline">
                                <Shield
                                  className="size-3 text-muted-foreground"
                                  aria-hidden="true"
                                />
                                <span>{role.name}</span>
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <>
                            {/* @strip:tenant:start */}
                            <span className="text-xs text-muted-foreground">
                              {assignment.membershipRole === "owner"
                                ? "All permissions (Owner)"
                                : "No roles assigned"}
                            </span>
                            {/* @strip:tenant:fallback */}
                            {/*
                            <span className="text-xs text-muted-foreground">
                              No roles assigned
                            </span>
                            */}
                            {/* @strip:tenant:end */}
                          </>
                        )}
                      </TableCell>
                      {canAssignRoles ? (
                        <TableCell className="text-right">
                          {/* @strip:tenant:start */}
                          {assignment.membershipRole === "owner" && !isOwner ? (
                            <span className="text-xs text-muted-foreground">
                              Owner
                            </span>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setEditingAssignment(assignment)}
                            >
                              <span>Manage roles</span>
                              <span className="sr-only">
                                {" "}
                                for {assignment.user.name}
                              </span>
                            </Button>
                          )}
                          {/* @strip:tenant:fallback */}
                          {/*
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setEditingAssignment(assignment)}
                          >
                            <span>Manage roles</span>
                            <span className="sr-only">
                              {" "}
                              for {assignment.user.name}
                            </span>
                          </Button>
                          */}
                          {/* @strip:tenant:end */}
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

      <Dialog
        open={Boolean(editingAssignment)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingAssignment(null);
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Manage user roles</DialogTitle>
            <DialogDescription>
              {editingAssignment ? (
                <>
                  Select RBAC roles assigned to{" "}
                  <span className="font-medium text-foreground">
                    {editingAssignment.user.name}
                  </span>{" "}
                  ({editingAssignment.user.email}).
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          {editingAssignment ? (
            <AssignRolesContent
              key={editingAssignment.user.id}
              assignment={editingAssignment}
              roles={availableRoles}
              rolesLoading={rolesQuery.isPending}
              rolesError={rolesQuery.error}
              heldPermissions={permissions}
              isOwner={isOwner}
              onClose={() => setEditingAssignment(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
