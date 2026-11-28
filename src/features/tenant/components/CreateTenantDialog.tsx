"use client";

import * as React from "react";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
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
import { useCreateTenant } from "@/features/tenant/hooks";
import { ApiClientError } from "@/lib/api-client";
import { createTenantSchema } from "@/shared/schemas/tenant.schema";

interface CreateTenantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (tenant: { id: string; name: string; slug: string }) => void;
}

/**
 * Accessible modal dialog for creating a new workspace with optional custom slug.
 */
export function CreateTenantDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateTenantDialogProps) {
  const router = useRouter();
  const createTenant = useCreateTenant();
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

  function resetForm() {
    setName("");
    setSlug("");
    setFieldErrors({});
    setFormError(null);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      resetForm();
    }
    onOpenChange(nextOpen);
  }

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
      resetForm();
      onOpenChange(false);
      onCreated?.(result.tenant);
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
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create workspace</DialogTitle>
          <DialogDescription>
            Set up a shared workspace for your team, members, and settings.
          </DialogDescription>
        </DialogHeader>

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
                automatically.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={createTenant.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createTenant.isPending}
              aria-busy={createTenant.isPending}
            >
              {createTenant.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Creating...</span>
                </>
              ) : (
                "Create workspace"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
