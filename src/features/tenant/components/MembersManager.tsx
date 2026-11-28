"use client";

import * as React from "react";
import { useState } from "react";
import {
  AlertCircle,
  Loader2,
  Mail,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
// @strip:rbac:start
// @strip:rbac:fallback
// import {
//   Select,
//   SelectContent,
//   SelectItem,
//   SelectTrigger,
//   SelectValue,
// } from "@/components/ui/select";
// @strip:rbac:end
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMe } from "@/features/auth/hooks";
// @strip:rbac:start
import { canAccess } from "@/features/rbac/can-access";
import { Can } from "@/features/rbac/components/Can";
// @strip:rbac:end
import {
  useRemoveMember,
  useRevokeInvitation,
  useTenantInvitations,
  useTenantMembers,
  // @strip:rbac:start
  // @strip:rbac:fallback
  // useUpdateMemberRole,
  // @strip:rbac:end
  type TenantMemberItem,
} from "@/features/tenant/hooks";
import { ApiClientError } from "@/lib/api-client";
import { CopyInviteLinkButton, InviteMemberDialog } from "./InviteMemberDialog";
import { WorkspaceOnboardingCard } from "./WorkspaceOnboardingCard";

function formatShortDate(value: string | Date): string {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

function getMemberInitials(name: string, email: string): string {
  const source = name.trim() || email.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || "U";
}

/**
 * Workspace members and pending invitations manager supporting Mode 1 RBAC and
 * Mode 2 tier roles (`owner` > `admin` > `member`).
 */
export function MembersManager() {
  const meQuery = useMe();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<TenantMemberItem | null>(
    null,
  );
  const [revokingId, setRevokingId] = useState<string | null>(null);
  // @strip:rbac:start
  // @strip:rbac:fallback
  // const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(
  //   null,
  // );
  // @strip:rbac:end

  const me = meQuery.data;
  const activeTenant = me?.activeTenant ?? null;
  const membership = me?.membership ?? null;
  const tenantId = activeTenant?.id;

  // @strip:rbac:start
  const isOwner = membership?.role === "owner";
  const rbacEnabled = me?.rbacEnabled ?? false;
  const heldPermissions = me?.permissions ?? [];
  const canReadMembers = Boolean(
    membership &&
    canAccess({
      rbacEnabled,
      permissions: heldPermissions,
      required: "member:read",
      isOwner,
    }),
  );
  const canInviteMembers = Boolean(
    membership &&
    (rbacEnabled
      ? canAccess({
          rbacEnabled,
          permissions: heldPermissions,
          required: "member:invite",
          isOwner,
        })
      : isOwner),
  );
  const canRemoveMembers = Boolean(
    membership &&
    (rbacEnabled
      ? canAccess({
          rbacEnabled,
          permissions: heldPermissions,
          required: "member:remove",
          isOwner,
        })
      : isOwner),
  );
  // @strip:rbac:fallback
  // const canReadMembers = Boolean(membership);
  // const canInviteMembers =
  //   membership?.role === "owner" || membership?.role === "admin";
  // const canRemoveMembers =
  //   membership?.role === "owner" || membership?.role === "admin";
  // const canChangeMemberRole = membership?.role === "owner";
  // @strip:rbac:end

  const membersQuery = useTenantMembers(
    tenantId,
    Boolean(tenantId) && canReadMembers,
  );
  const invitationsQuery = useTenantInvitations(
    tenantId,
    Boolean(tenantId) && canReadMembers,
  );
  const removeMember = useRemoveMember(tenantId);
  const revokeInvitation = useRevokeInvitation(tenantId);
  // @strip:rbac:start
  // @strip:rbac:fallback
  // const updateMemberRole = useUpdateMemberRole(tenantId);
  // @strip:rbac:end

  if (meQuery.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  if (meQuery.isError || !me) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          {meQuery.error instanceof Error
            ? meQuery.error.message
            : "Unable to load workspace membership."}
        </span>
      </div>
    );
  }

  if (me.tenants.length === 0 || !activeTenant) {
    return <WorkspaceOnboardingCard />;
  }

  if (!canReadMembers) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Workspace Members</h2>
          </CardTitle>
          <CardDescription>
            You do not have permission to view workspace members for{" "}
            {activeTenant.name}.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  async function handleConfirmRemoveMember() {
    if (!memberToRemove) {
      return;
    }
    try {
      await removeMember.mutateAsync(memberToRemove.userId);
      toast.success(`Removed ${memberToRemove.user.name} from workspace`);
      setMemberToRemove(null);
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to remove member";
      toast.error(message);
    }
  }

  async function handleRevokeInvitation(invitationId: string, email: string) {
    setRevokingId(invitationId);
    try {
      await revokeInvitation.mutateAsync(invitationId);
      toast.success(`Revoked invitation for ${email}`);
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to revoke invitation";
      toast.error(message);
    } finally {
      setRevokingId(null);
    }
  }

  // @strip:rbac:start
  // @strip:rbac:fallback
  // async function handleChangeMemberRole(
  //   member: TenantMemberItem,
  //   nextRole: "admin" | "member",
  // ) {
  //   if (member.role === nextRole) {
  //     return;
  //   }
  //   setUpdatingRoleUserId(member.userId);
  //   try {
  //     await updateMemberRole.mutateAsync({
  //       userId: member.userId,
  //       role: nextRole,
  //     });
  //     toast.success(`Updated ${member.user.name}'s role to ${nextRole}`);
  //   } catch (error) {
  //     const message =
  //       error instanceof ApiClientError
  //         ? error.message
  //         : "Unable to update member role";
  //     toast.error(message);
  //   } finally {
  //     setUpdatingRoleUserId(null);
  //   }
  // }
  // @strip:rbac:end

  const members = membersQuery.data?.members ?? [];
  const invitations = invitationsQuery.data?.invitations ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Users
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>Members</span>
                {!membersQuery.isPending ? (
                  <Badge variant="secondary">{members.length}</Badge>
                ) : null}
              </h2>
            </CardTitle>
            <CardDescription>
              People with access to{" "}
              <span className="font-medium text-foreground">
                {activeTenant.name}
              </span>
              .
            </CardDescription>
          </div>
          {/* @strip:rbac:start */}
          <Can permission="member:invite" allowWhenDisabled={isOwner}>
            <Button type="button" size="sm" onClick={() => setInviteOpen(true)}>
              <UserPlus className="size-4" aria-hidden="true" />
              <span>Invite member</span>
            </Button>
          </Can>
          {/* @strip:rbac:fallback */}
          {/*
          {canInviteMembers ? (
            <Button type="button" size="sm" onClick={() => setInviteOpen(true)}>
              <UserPlus className="size-4" aria-hidden="true" />
              <span>Invite member</span>
            </Button>
          ) : null}
          */}
          {/* @strip:rbac:end */}
        </CardHeader>
        <CardContent>
          {membersQuery.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : membersQuery.isError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                {membersQuery.error instanceof Error
                  ? membersQuery.error.message
                  : "Unable to load workspace members."}
              </span>
            </div>
          ) : members.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No members found in this workspace.
            </p>
          ) : (
            <Table aria-label="Workspace members">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Member</TableHead>
                  <TableHead scope="col">Role</TableHead>
                  <TableHead scope="col">Joined</TableHead>
                  {canRemoveMembers ? (
                    <TableHead scope="col" className="text-right">
                      Actions
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => {
                  const isCurrentUser = member.userId === me.user.id;
                  return (
                    <TableRow key={member.id}>
                      <th
                        scope="row"
                        className="border-b border-border p-3 text-left align-middle font-normal whitespace-nowrap"
                      >
                        <div className="flex items-center gap-3">
                          <Avatar className="size-8">
                            <AvatarImage
                              src={member.user.image ?? undefined}
                              alt={member.user.name}
                            />
                            <AvatarFallback>
                              {getMemberInitials(
                                member.user.name,
                                member.user.email,
                              )}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-medium text-foreground">
                                {member.user.name}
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
                              {member.user.email}
                            </p>
                          </div>
                        </div>
                      </th>
                      <TableCell>
                        {/* @strip:rbac:start */}
                        <Badge
                          variant={
                            member.role === "owner" ? "default" : "secondary"
                          }
                          className="capitalize"
                        >
                          {member.role}
                        </Badge>
                        {/* @strip:rbac:fallback */}
                        {/*
                        {canChangeMemberRole && member.role !== "owner" ? (
                          <Select
                            value={member.role}
                            disabled={updatingRoleUserId === member.userId}
                            onValueChange={(value) => {
                              if (value === "admin" || value === "member") {
                                void handleChangeMemberRole(member, value);
                              }
                            }}
                          >
                            <SelectTrigger
                              size="sm"
                              aria-label={`Change role for ${member.user.name}`}
                              className="w-28 capitalize"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="admin">Admin</SelectItem>
                              <SelectItem value="member">Member</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          <Badge
                            variant={
                              member.role === "owner" ? "default" : "secondary"
                            }
                            className="capitalize"
                          >
                            {member.role}
                          </Badge>
                        )}
                        */}
                        {/* @strip:rbac:end */}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatShortDate(member.createdAt)}
                      </TableCell>
                      {canRemoveMembers ? (
                        <TableCell className="text-right">
                          {member.role !== "owner" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={() => setMemberToRemove(member)}
                            >
                              <UserMinus
                                className="size-4"
                                aria-hidden="true"
                              />
                              <span>Remove</span>
                              <span className="sr-only">
                                {" "}
                                {member.user.name}
                              </span>
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Owner
                            </span>
                          )}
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

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Mail
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Pending invitations</span>
              {!invitationsQuery.isPending ? (
                <Badge variant="secondary">{invitations.length}</Badge>
              ) : null}
            </h2>
          </CardTitle>
          <CardDescription>
            Share an invite link directly with a teammate. Links remain valid
            for 7 days until accepted or revoked.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {invitationsQuery.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : invitationsQuery.isError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                {invitationsQuery.error instanceof Error
                  ? invitationsQuery.error.message
                  : "Unable to load pending invitations."}
              </span>
            </div>
          ) : invitations.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pending invitations for this workspace.
            </p>
          ) : (
            <Table aria-label="Pending workspace invitations">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Email</TableHead>
                  <TableHead scope="col">Role</TableHead>
                  <TableHead scope="col">Expires</TableHead>
                  <TableHead scope="col">Invite link</TableHead>
                  {canInviteMembers ? (
                    <TableHead scope="col" className="text-right">
                      Actions
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((invitation) => (
                  <TableRow key={invitation.id}>
                    <th
                      scope="row"
                      className="border-b border-border p-3 text-left align-middle font-medium whitespace-nowrap text-foreground"
                    >
                      {invitation.email}
                    </th>
                    <TableCell>
                      {/* @strip:rbac:start */}
                      <Badge variant="outline">
                        {invitation.rbacRole?.name ?? "Member (default)"}
                      </Badge>
                      {/* @strip:rbac:fallback */}
                      {/*
                      <Badge variant="outline" className="capitalize">
                        {invitation.memberRole}
                      </Badge>
                      */}
                      {/* @strip:rbac:end */}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <span className="inline-flex items-center gap-2">
                        <span>{formatShortDate(invitation.expiresAt)}</span>
                        {invitation.isExpired ? (
                          <Badge variant="destructive">Expired</Badge>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell>
                      <CopyInviteLinkButton
                        token={invitation.token}
                        targetDescription={invitation.email}
                      />
                    </TableCell>
                    {canInviteMembers ? (
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={revokingId === invitation.id}
                          onClick={() => {
                            void handleRevokeInvitation(
                              invitation.id,
                              invitation.email,
                            );
                          }}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          {revokingId === invitation.id ? (
                            <Loader2
                              className="size-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Trash2 className="size-4" aria-hidden="true" />
                          )}
                          <span>Revoke</span>
                          <span className="sr-only">
                            {" "}
                            invitation for {invitation.email}
                          </span>
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* @strip:rbac:start */}
      <Can permission="member:invite" allowWhenDisabled={isOwner}>
        <InviteMemberDialog
          tenantId={activeTenant.id}
          tenantName={activeTenant.name}
          open={inviteOpen}
          onOpenChange={setInviteOpen}
        />
      </Can>
      {/* @strip:rbac:fallback */}
      {/*
      {canInviteMembers ? (
        <InviteMemberDialog
          tenantId={activeTenant.id}
          tenantName={activeTenant.name}
          open={inviteOpen}
          onOpenChange={setInviteOpen}
        />
      ) : null}
      */}
      {/* @strip:rbac:end */}

      <Dialog
        open={Boolean(memberToRemove)}
        onOpenChange={(open) => {
          if (!open && !removeMember.isPending) {
            setMemberToRemove(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove workspace member?</DialogTitle>
            <DialogDescription>
              {memberToRemove ? (
                <>
                  <span className="font-medium text-foreground">
                    {memberToRemove.user.name}
                  </span>{" "}
                  ({memberToRemove.user.email}) will immediately lose access to{" "}
                  <span className="font-medium text-foreground">
                    {activeTenant.name}
                  </span>
                  .
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setMemberToRemove(null)}
              disabled={removeMember.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={removeMember.isPending}
              aria-busy={removeMember.isPending}
              onClick={() => {
                void handleConfirmRemoveMember();
              }}
            >
              {removeMember.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Removing...</span>
                </>
              ) : (
                "Remove member"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
