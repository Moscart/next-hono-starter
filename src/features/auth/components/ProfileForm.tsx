"use client";

import * as React from "react";
import { useRef, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import { useMe, useUpdateProfile } from "@/features/auth/hooks";
import { ApiClientError } from "@/lib/api-client";
import { updateProfileSchema } from "@/shared/schemas/auth.schema";
import type { AuthUser } from "@/shared/types/auth";

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || "U";
}

function ProfileFormFields({ user }: { user: AuthUser }) {
  const updateProfile = useUpdateProfile();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(user.name);
  const [image, setImage] = useState(user.image ?? "");
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    image?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = updateProfileSchema.safeParse({
      name,
      image: image.trim(),
    });

    if (!parsed.success) {
      const nextErrors: { name?: string; image?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "name" && !nextErrors.name) {
          nextErrors.name = issue.message;
        } else if (key === "image" && !nextErrors.image) {
          nextErrors.image = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      if (nextErrors.name) {
        nameInputRef.current?.focus();
      } else if (nextErrors.image) {
        imageInputRef.current?.focus();
      }
      return;
    }

    try {
      await updateProfile.mutateAsync(parsed.data);
      toast.success("Profile updated");
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : "Unable to update profile. Please try again.";
      setFormError(message);
      toast.error(message);
    }
  }

  const previewImage = image.trim() || undefined;

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-6">
      <div className="flex items-center gap-4">
        <Avatar className="size-14">
          <AvatarImage src={previewImage} alt={name || user.name} />
          <AvatarFallback className="text-sm">
            {getInitials(name || user.name, user.email)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate font-medium">{name.trim() || user.name}</p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
      </div>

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
        <Label htmlFor="profile-email">Email</Label>
        <Input
          id="profile-email"
          name="email"
          type="email"
          value={user.email}
          disabled
          readOnly
          aria-describedby="profile-email-help"
        />
        <p id="profile-email-help" className="text-xs text-muted-foreground">
          Your account email address.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="profile-name">Full name</Label>
        <Input
          ref={nameInputRef}
          id="profile-name"
          name="name"
          type="text"
          autoComplete="name"
          maxLength={100}
          required
          aria-invalid={fieldErrors.name ? true : undefined}
          aria-describedby={fieldErrors.name ? "profile-name-error" : undefined}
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
          <p id="profile-name-error" className="text-xs text-destructive">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="profile-image">Avatar URL</Label>
        <Input
          ref={imageInputRef}
          id="profile-image"
          name="image"
          type="url"
          autoComplete="photo"
          spellCheck={false}
          placeholder="https://example.com/avatar.png"
          aria-invalid={fieldErrors.image ? true : undefined}
          aria-describedby={
            fieldErrors.image ? "profile-image-error" : "profile-image-help"
          }
          value={image}
          onChange={(event) => {
            setImage(event.target.value);
            if (fieldErrors.image) {
              setFieldErrors((prev) => ({ ...prev, image: undefined }));
            }
            if (formError) {
              setFormError(null);
            }
          }}
        />
        {fieldErrors.image ? (
          <p id="profile-image-error" className="text-xs text-destructive">
            {fieldErrors.image}
          </p>
        ) : (
          <p id="profile-image-help" className="text-xs text-muted-foreground">
            Optional HTTPS image URL for your profile avatar.
          </p>
        )}
      </div>

      <Button
        type="submit"
        disabled={updateProfile.isPending}
        aria-busy={updateProfile.isPending}
      >
        {updateProfile.isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>Saving...</span>
          </>
        ) : (
          "Save changes"
        )}
      </Button>
    </form>
  );
}

/**
 * Personal profile editor backed by `useMe()` and `PATCH /api/me/profile`.
 */
export function ProfileForm() {
  const { data, isPending, isError, error } = useMe();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>
          Manage your display name and profile avatar.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Skeleton className="size-14 rounded-full" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-48" />
              </div>
            </div>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-32" />
          </div>
        ) : isError || !data?.user ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
          >
            <AlertCircle
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>
              {error instanceof Error
                ? error.message
                : "Unable to load profile information."}
            </span>
          </div>
        ) : (
          <ProfileFormFields
            key={`${data.user.id}:${data.user.name}:${data.user.image ?? ""}`}
            user={data.user}
          />
        )}
      </CardContent>
    </Card>
  );
}
