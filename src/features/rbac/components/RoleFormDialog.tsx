"use client";

import * as React from "react";
import { useId, useRef, useState } from "react";
import { AlertCircle, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  useCreateRole,
  useUpdateRole,
  type RbacRoleItem,
} from "@/features/rbac/hooks";
import { ApiClientError } from "@/lib/api-client";
import {
  ALL_PERMISSIONS,
  PERMISSION_GROUPS,
  type Permission,
} from "@/shared/permissions";
import {
  createRoleSchema,
  updateRoleSchema,
} from "@/shared/schemas/rbac.schema";

interface RoleFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role?: RbacRoleItem | null;
  heldPermissions: readonly Permission[];
  isOwner?: boolean;
}

export interface BuildUpdateRolePayloadInput {
  name: string;
  description: string;
  permissions: readonly Permission[];
}

function haveSamePermissionSet(
  current: readonly Permission[],
  next: readonly Permission[],
): boolean {
  const currentSet = new Set(current);
  const nextSet = new Set(next);
  if (currentSet.size !== nextSet.size) {
    return false;
  }
  for (const permission of currentSet) {
    if (!nextSet.has(permission)) {
      return false;
    }
  }
  return true;
}

/**
 * Builds an `updateRoleSchema`-compatible payload, omitting `permissions` when
 * the edited permission set matches `role.permissions`.
 */
export function buildUpdateRolePayload(
  role: { permissions: readonly Permission[] },
  { name, description, permissions }: BuildUpdateRolePayloadInput,
): {
  name: string;
  description: string | null;
  permissions?: Permission[];
} {
  const trimmedDescription = description.trim();
  const payload: {
    name: string;
    description: string | null;
    permissions?: Permission[];
  } = {
    name,
    description: trimmedDescription === "" ? null : trimmedDescription,
  };

  if (!haveSamePermissionSet(role.permissions, permissions)) {
    payload.permissions = [...permissions];
  }

  return payload;
}

interface RoleFormContentProps {
  role?: RbacRoleItem | null;
  heldPermissions: readonly Permission[];
  isOwner: boolean;
  onClose: () => void;
}

function RoleFormContent({
  role,
  heldPermissions,
  isOwner,
  onClose,
}: RoleFormContentProps) {
  const isEditing = Boolean(role);
  const createRole = useCreateRole();
  const updateRole = useUpdateRole();
  const isPending = createRole.isPending || updateRole.isPending;

  const formId = useId();
  const nameId = useId();
  const nameHelpId = useId();
  const nameErrorId = useId();
  const descriptionId = useId();
  const descriptionHelpId = useId();
  const descriptionErrorId = useId();

  const nameInputRef = useRef<HTMLInputElement>(null);
  const descriptionInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(role?.name ?? "");
  const [nameTouched, setNameTouched] = useState(false);
  const [description, setDescription] = useState(role?.description ?? "");
  const [descriptionTouched, setDescriptionTouched] = useState(false);
  const [selectedPermissions, setSelectedPermissions] = useState<Permission[]>(
    () => (role ? [...role.permissions] : []),
  );
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    description?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);

  const heldSet = new Set(heldPermissions);
  const hasRestrictedPermissions =
    !isOwner && ALL_PERMISSIONS.some((perm) => !heldSet.has(perm));

  function validateNameField(value: string): string | undefined {
    const check = createRoleSchema.shape.name.safeParse(value);
    return check.success
      ? undefined
      : (check.error.issues[0]?.message ?? "Role name is invalid");
  }

  function validateDescriptionField(value: string): string | undefined {
    if (!value.trim()) {
      return undefined;
    }
    const check = createRoleSchema.shape.description.safeParse(value);
    return check.success
      ? undefined
      : (check.error.issues[0]?.message ?? "Description is invalid");
  }

  function togglePermission(permission: Permission, checked: boolean) {
    if (!isOwner && !heldSet.has(permission)) {
      return;
    }
    setSelectedPermissions((prev) => {
      if (checked) {
        return prev.includes(permission) ? prev : [...prev, permission];
      }
      return prev.filter((item) => item !== permission);
    });
    if (formError) {
      setFormError(null);
    }
  }

  function applyValidationIssues(
    issues: readonly { path: readonly PropertyKey[]; message: string }[],
  ) {
    const nextErrors: { name?: string; description?: string } = {};
    for (const issue of issues) {
      const key = issue.path[0];
      if (key === "name" && !nextErrors.name) {
        nextErrors.name = issue.message;
      } else if (key === "description" && !nextErrors.description) {
        nextErrors.description = issue.message;
      }
    }
    setFieldErrors(nextErrors);
    if (nextErrors.name) {
      nameInputRef.current?.focus();
    } else if (nextErrors.description) {
      descriptionInputRef.current?.focus();
    } else {
      setFormError(issues[0]?.message ?? "Please check your role input.");
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    if (isEditing && role) {
      const parsed = updateRoleSchema.safeParse(
        buildUpdateRolePayload(role, {
          name,
          description,
          permissions: selectedPermissions,
        }),
      );

      if (!parsed.success) {
        applyValidationIssues(parsed.error.issues);
        return;
      }

      try {
        const result = await updateRole.mutateAsync({
          roleId: role.id,
          data: parsed.data,
        });
        toast.success(`Updated role "${result.role.name}"`);
        onClose();
      } catch (error) {
        const message =
          error instanceof ApiClientError
            ? error.message
            : "Unable to update role. Please try again.";
        setFormError(message);
        toast.error(message);
      }
      return;
    }

    const trimmedDescription = description.trim();
    const parsed = createRoleSchema.safeParse({
      name,
      description: trimmedDescription === "" ? undefined : trimmedDescription,
      permissions: selectedPermissions,
    });

    if (!parsed.success) {
      applyValidationIssues(parsed.error.issues);
      return;
    }

    try {
      const result = await createRole.mutateAsync(parsed.data);
      toast.success(`Created role "${result.role.name}"`);
      onClose();
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to create role. Please try again.";
      setFormError(message);
      toast.error(message);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-5">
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

      <div className="space-y-2">
        <Label htmlFor={nameId}>Role name</Label>
        <p id={nameHelpId} className="text-xs text-muted-foreground">
          2–50 characters.{" "}
          {role?.isSystem
            ? "Built-in system role slug remains fixed."
            : "A unique slug is generated from this name."}
        </p>
        <Input
          ref={nameInputRef}
          id={nameId}
          name="name"
          type="text"
          placeholder="Support Lead"
          minLength={2}
          maxLength={50}
          required
          autoFocus
          aria-invalid={fieldErrors.name ? true : undefined}
          aria-describedby={
            fieldErrors.name ? `${nameHelpId} ${nameErrorId}` : nameHelpId
          }
          value={name}
          onBlur={() => {
            if (!nameTouched) {
              return;
            }
            const err = validateNameField(name);
            if (err) {
              setFieldErrors((prev) => ({ ...prev, name: err }));
            }
          }}
          onChange={(event) => {
            const nextValue = event.target.value;
            setName(nextValue);
            setNameTouched(true);
            if (fieldErrors.name && !validateNameField(nextValue)) {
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
        <Label htmlFor={descriptionId}>Description (optional)</Label>
        <p id={descriptionHelpId} className="text-xs text-muted-foreground">
          Summarize what members with this role can do (up to 255 characters).
        </p>
        <Input
          ref={descriptionInputRef}
          id={descriptionId}
          name="description"
          type="text"
          placeholder="Can invite members and review role assignments"
          maxLength={255}
          aria-invalid={fieldErrors.description ? true : undefined}
          aria-describedby={
            fieldErrors.description
              ? `${descriptionHelpId} ${descriptionErrorId}`
              : descriptionHelpId
          }
          value={description}
          onBlur={() => {
            if (!descriptionTouched) {
              return;
            }
            const err = validateDescriptionField(description);
            if (err) {
              setFieldErrors((prev) => ({ ...prev, description: err }));
            }
          }}
          onChange={(event) => {
            const nextValue = event.target.value;
            setDescription(nextValue);
            setDescriptionTouched(true);
            if (
              fieldErrors.description &&
              !validateDescriptionField(nextValue)
            ) {
              setFieldErrors((prev) => ({ ...prev, description: undefined }));
            }
            if (formError) {
              setFormError(null);
            }
          }}
        />
        {fieldErrors.description ? (
          <p id={descriptionErrorId} className="text-xs text-destructive">
            {fieldErrors.description}
          </p>
        ) : null}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-foreground">
            Permissions
          </span>
          <Badge variant="secondary">
            {selectedPermissions.length} selected
          </Badge>
        </div>

        {hasRestrictedPermissions ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Permissions you do not hold are disabled and cannot be granted.
            </span>
          </p>
        ) : null}

        <div className="max-h-72 space-y-4 overflow-y-auto pr-1">
          {PERMISSION_GROUPS.map((group) => (
            <fieldset key={group.group} className="space-y-2">
              <legend className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {group.group}
              </legend>
              <div className="space-y-2">
                {group.permissions.map((perm) => {
                  const checkboxId = `${formId}-perm-${perm.key}`;
                  const descId = `${formId}-perm-desc-${perm.key}`;
                  const isChecked = selectedPermissions.includes(perm.key);
                  const isDisabled = !isOwner && !heldSet.has(perm.key);

                  return (
                    <div
                      key={perm.key}
                      className="flex items-start gap-3 rounded-md border p-3 transition-colors has-[:disabled]:opacity-60"
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={isChecked}
                        disabled={isDisabled}
                        aria-describedby={descId}
                        className="mt-0.5"
                        onCheckedChange={(checked) => {
                          togglePermission(perm.key, checked === true);
                        }}
                      />
                      <Label
                        htmlFor={checkboxId}
                        className="flex min-h-11 flex-1 cursor-pointer flex-col items-start justify-center gap-0.5 leading-snug"
                      >
                        <span className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                          <span>{perm.label}</span>
                          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground">
                            {perm.key}
                          </code>
                          {isDisabled ? (
                            <span className="text-[11px] font-normal text-muted-foreground">
                              (Not held)
                            </span>
                          ) : null}
                        </span>
                        <span
                          id={descId}
                          className="text-xs font-normal text-muted-foreground"
                        >
                          {perm.description}
                        </span>
                      </Label>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending} aria-busy={isPending}>
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>{isEditing ? "Saving..." : "Creating..."}</span>
            </>
          ) : isEditing ? (
            "Save changes"
          ) : (
            "Create role"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Accessible modal dialog for creating or editing an RBAC role with grouped
 * permission checkboxes and non-owner privilege-escalation prevention.
 */
export function RoleFormDialog({
  open,
  onOpenChange,
  role,
  heldPermissions,
  isOwner = false,
}: RoleFormDialogProps) {
  const isEditing = Boolean(role);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit role" : "Create role"}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Update the role name, description, and granted permissions."
              : "Create a custom role and choose which permissions it grants."}
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <RoleFormContent
            key={`${role?.id ?? "new"}:${open}`}
            role={role}
            heldPermissions={heldPermissions}
            isOwner={isOwner}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
