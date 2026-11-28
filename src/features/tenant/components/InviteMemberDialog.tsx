"use client";

import * as React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Check, Copy, Loader2, MailPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useCreateInvitation,
  // @strip:rbac:start
  useTenantRbacRoles,
  // @strip:rbac:end
} from "@/features/tenant/hooks";
import { ApiClientError } from "@/lib/api-client";
import { createInvitationSchema } from "@/shared/schemas/tenant.schema";

// @strip:rbac:start
const DEFAULT_RBAC_ROLE_VALUE = "__default__";
// @strip:rbac:end

export function buildInviteUrl(token: string): string {
  const path = `/invite/${token}`;
  if (typeof window === "undefined") {
    return path;
  }
  return `${window.location.origin}${path}`;
}

interface CopyInviteLinkButtonProps {
  token: string;
  targetDescription?: string;
  size?: "default" | "sm";
  variant?: "default" | "outline" | "secondary" | "ghost";
  className?: string;
}

/**
 * Accessible clipboard copy button with a separate `role="status"` announcement
 * region outside the button and non-disabling state transitions.
 */
export function CopyInviteLinkButton({
  token,
  targetDescription,
  size = "sm",
  variant = "outline",
  className,
}: CopyInviteLinkButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [liveMessage, setLiveMessage] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncementRef = useRef("");

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    const url = buildInviteUrl(token);
    let ok = false;

    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      ok = false;
    }

    let message = ok ? "Copied" : "Copy failed";
    if (message === lastAnnouncementRef.current) {
      message += "\u00A0";
    }
    lastAnnouncementRef.current = message;

    setStatus(ok ? "copied" : "failed");
    setLiveMessage(message);

    if (ok) {
      toast.success("Invitation link copied");
    } else {
      toast.error("Unable to copy link. Copy it from the field instead.");
    }

    timerRef.current = setTimeout(() => {
      setStatus("idle");
      setLiveMessage("");
    }, 2000);
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size={size}
        variant={variant}
        onClick={() => {
          void handleCopy();
        }}
        className={className}
      >
        {status === "copied" ? (
          <Check className="size-4" aria-hidden="true" />
        ) : status === "failed" ? (
          <AlertCircle className="size-4" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
        <span>
          {status === "copied"
            ? "Copied"
            : status === "failed"
              ? "Copy failed"
              : "Copy link"}
        </span>
        {targetDescription ? (
          <span className="sr-only"> for {targetDescription}</span>
        ) : null}
      </Button>
      <span role="status" className="sr-only">
        {liveMessage}
      </span>
    </span>
  );
}

interface InviteMemberDialogProps {
  tenantId: string;
  tenantName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Modal dialog to invite a member by email and immediately share a copyable `/invite/<token>` link.
 */
export function InviteMemberDialog({
  tenantId,
  tenantName,
  open,
  onOpenChange,
}: InviteMemberDialogProps) {
  const createInvitation = useCreateInvitation(tenantId);
  // @strip:rbac:start
  const rbacRolesQuery = useTenantRbacRoles(tenantId, open);
  // @strip:rbac:end

  const emailId = useId();
  const emailErrorId = useId();
  const roleSelectId = useId();
  const inviteLinkId = useId();
  const emailInputRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState("");
  // @strip:rbac:start
  const [selectedRbacRoleId, setSelectedRbacRoleId] = useState(
    DEFAULT_RBAC_ROLE_VALUE,
  );
  // @strip:rbac:fallback
  // const [memberRole, setMemberRole] = useState<"admin" | "member">("member");
  // @strip:rbac:end
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<{
    email: string;
    token: string;
  } | null>(null);

  function resetDialogState() {
    setEmail("");
    // @strip:rbac:start
    setSelectedRbacRoleId(DEFAULT_RBAC_ROLE_VALUE);
    // @strip:rbac:fallback
    // setMemberRole("member");
    // @strip:rbac:end
    setEmailError(null);
    setFormError(null);
    setCreatedInvite(null);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      resetDialogState();
    }
    onOpenChange(nextOpen);
  }

  function validateEmailOnBlur() {
    if (!email.trim()) {
      return;
    }
    const check = createInvitationSchema.shape.email.safeParse(email);
    if (!check.success) {
      setEmailError(
        check.error.issues[0]?.message ?? "Valid email is required",
      );
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailError(null);
    setFormError(null);

    // @strip:rbac:start
    const payload = {
      email,
      rbacRoleId:
        selectedRbacRoleId === DEFAULT_RBAC_ROLE_VALUE
          ? undefined
          : selectedRbacRoleId,
    };
    // @strip:rbac:fallback
    // const payload = {
    //   email,
    //   memberRole,
    // };
    // @strip:rbac:end

    const parsed = createInvitationSchema.safeParse(payload);
    if (!parsed.success) {
      const emailIssue = parsed.error.issues.find(
        (issue) => issue.path[0] === "email",
      );
      if (emailIssue) {
        setEmailError(emailIssue.message);
        emailInputRef.current?.focus();
      } else {
        setFormError(
          parsed.error.issues[0]?.message ??
            "Please check your invitation input.",
        );
      }
      return;
    }

    try {
      const result = await createInvitation.mutateAsync(parsed.data);
      setCreatedInvite({
        email: result.invitation.email,
        token: result.invitation.token,
      });
      toast.success(`Invitation created for ${result.invitation.email}`);
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to create invitation. Please try again.";
      setFormError(message);
      toast.error(message);
    }
  }

  // @strip:rbac:start
  const showRbacRoleSelect =
    Boolean(rbacRolesQuery.data?.canSelectRole) &&
    !rbacRolesQuery.data?.rbacDisabled &&
    (rbacRolesQuery.data?.roles.length ?? 0) > 0;
  // @strip:rbac:end

  const inviteUrl = createdInvite ? buildInviteUrl(createdInvite.token) : "";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite member</DialogTitle>
          <DialogDescription>
            Create a shareable invitation link for{" "}
            <span className="font-medium text-foreground">{tenantName}</span>.
          </DialogDescription>
        </DialogHeader>

        {createdInvite ? (
          <div className="space-y-4">
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              <p className="font-medium text-foreground">
                Invitation link ready
              </p>
              <p className="mt-1 text-muted-foreground">
                Share this link with{" "}
                <span className="font-medium text-foreground">
                  {createdInvite.email}
                </span>
                . It expires in 7 days.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor={inviteLinkId}>Invitation link</Label>
              <div className="flex items-center gap-2">
                <Input
                  id={inviteLinkId}
                  type="text"
                  readOnly
                  value={inviteUrl}
                  spellCheck={false}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <CopyInviteLinkButton
                  token={createdInvite.token}
                  targetDescription={createdInvite.email}
                  size="default"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={resetDialogState}
              >
                <MailPlus className="size-4" aria-hidden="true" />
                <span>Invite another</span>
              </Button>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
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
              <Label htmlFor={emailId}>Email address</Label>
              <Input
                ref={emailInputRef}
                id={emailId}
                name="email"
                type="email"
                placeholder="teammate@example.com"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                required
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? emailErrorId : undefined}
                value={email}
                onBlur={validateEmailOnBlur}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (emailError) {
                    setEmailError(null);
                  }
                  if (formError) {
                    setFormError(null);
                  }
                }}
              />
              {emailError ? (
                <p id={emailErrorId} className="text-xs text-destructive">
                  {emailError}
                </p>
              ) : null}
            </div>

            {/* @strip:rbac:start */}
            {showRbacRoleSelect ? (
              <div className="space-y-2">
                <Label htmlFor={roleSelectId}>Role (optional)</Label>
                <Select
                  value={selectedRbacRoleId}
                  onValueChange={setSelectedRbacRoleId}
                >
                  <SelectTrigger id={roleSelectId} className="w-full">
                    <SelectValue placeholder="Default (Member)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={DEFAULT_RBAC_ROLE_VALUE}>
                      Default (Member)
                    </SelectItem>
                    {rbacRolesQuery.data?.roles.map((role) => (
                      <SelectItem key={role.id} value={role.id}>
                        {role.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {/* @strip:rbac:fallback */}
            {/*
            <div className="space-y-2">
              <Label htmlFor={roleSelectId}>Workspace role</Label>
              <Select
                value={memberRole}
                onValueChange={(value) => {
                  if (value === "admin" || value === "member") {
                    setMemberRole(value);
                  }
                }}
              >
                <SelectTrigger id={roleSelectId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            */}
            {/* @strip:rbac:end */}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={createInvitation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createInvitation.isPending}
                aria-busy={createInvitation.isPending}
              >
                {createInvitation.isPending ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Creating invite...</span>
                  </>
                ) : (
                  "Create invitation"
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
