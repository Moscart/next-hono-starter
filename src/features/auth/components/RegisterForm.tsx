"use client";

import * as React from "react";
import { useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/features/auth/auth-client";
import { ME_QUERY_KEY } from "@/features/auth/hooks";
import { sanitizeCallbackUrl } from "@/features/auth/safe-redirect";
import { OAuthButtons } from "./OAuthButtons";

export interface RegisterValidationError {
  field: "name" | "email" | "password";
  message: string;
}

/**
 * Validates sign-up input before calling `authClient.signUp.email`, rejecting
 * whitespace-only names or emails and missing/too-short passwords.
 */
export function validateRegisterInput(input: {
  name: string;
  email: string;
  password: string;
}): RegisterValidationError | null {
  if (!input.name.trim()) {
    return {
      field: "name",
      message: "Please enter your full name.",
    };
  }
  if (!input.email.trim()) {
    return {
      field: "email",
      message: "Please enter your email address.",
    };
  }
  if (!input.password) {
    return {
      field: "password",
      message: "Please enter a password.",
    };
  }
  if (input.password.length < 8) {
    return {
      field: "password",
      message: "Password must be at least 8 characters.",
    };
  }
  return null;
}

/**
 * Accessible sign-up form supporting international names, autofill hints, and invite prefill.
 */
export function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const rawCallbackUrl = searchParams.get("callbackUrl");
  const safeCallbackUrl = sanitizeCallbackUrl(rawCallbackUrl);
  const prefilledEmail = searchParams.get("email") ?? "";

  const errorAlertId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState(prefilledEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<
    "name" | "email" | "password" | null
  >(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loginHref = rawCallbackUrl
    ? `/login?callbackUrl=${encodeURIComponent(safeCallbackUrl)}`
    : "/login";

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setInvalidField(null);

    const validationError = validateRegisterInput({ name, email, password });
    if (validationError) {
      setErrorMessage(validationError.message);
      setInvalidField(validationError.field);
      if (validationError.field === "name") {
        nameInputRef.current?.focus();
      } else if (validationError.field === "email") {
        emailInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }

    setIsSubmitting(true);

    try {
      const { error } = await authClient.signUp.email({
        name: name.trim(),
        email: email.trim(),
        password,
      });

      if (error) {
        setErrorMessage(
          error.message ?? "Unable to create account. Please check your input.",
        );
        return;
      }

      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      toast.success("Account created");
      router.push(safeCallbackUrl);
      router.refresh();
    } catch {
      setErrorMessage("Unable to create account right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const isNameInvalid = Boolean(
    errorMessage && (!invalidField || invalidField === "name"),
  );
  const isEmailInvalid = Boolean(
    errorMessage && (!invalidField || invalidField === "email"),
  );
  const isPasswordInvalid = Boolean(
    errorMessage && (!invalidField || invalidField === "password"),
  );

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="space-y-4"
        aria-labelledby="register-heading"
      >
        {errorMessage ? (
          <div
            id={errorAlertId}
            role="alert"
            aria-live="polite"
            className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
          >
            <AlertCircle
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="name">Full name</Label>
          <Input
            ref={nameInputRef}
            type="text"
            id="name"
            name="name"
            autoComplete="name"
            enterKeyHint="next"
            placeholder="Ada Lovelace"
            maxLength={100}
            required
            aria-invalid={isNameInvalid ? true : undefined}
            aria-describedby={isNameInvalid ? errorAlertId : undefined}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (errorMessage) {
                setErrorMessage(null);
                setInvalidField(null);
              }
            }}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            ref={emailInputRef}
            type="email"
            id="email"
            name="email"
            autoComplete="username"
            spellCheck={false}
            enterKeyHint="next"
            placeholder="you@example.com"
            required
            aria-invalid={isEmailInvalid ? true : undefined}
            aria-describedby={isEmailInvalid ? errorAlertId : undefined}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (errorMessage) {
                setErrorMessage(null);
                setInvalidField(null);
              }
            }}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="new-password">Password</Label>
          <div className="relative">
            <Input
              ref={passwordInputRef}
              type={showPassword ? "text" : "password"}
              id="new-password"
              name="password"
              autoComplete="new-password"
              enterKeyHint="done"
              minLength={8}
              required
              aria-describedby={
                isPasswordInvalid
                  ? `password-constraints ${errorAlertId}`
                  : "password-constraints"
              }
              aria-invalid={isPasswordInvalid ? true : undefined}
              className="pr-11"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                  setInvalidField(null);
                }
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? (
                <EyeOff className="size-4" aria-hidden="true" />
              ) : (
                <Eye className="size-4" aria-hidden="true" />
              )}
            </Button>
          </div>
          <p
            id="password-constraints"
            className="text-xs text-muted-foreground"
          >
            Must be at least 8 characters.
          </p>
        </div>

        <Button
          type="submit"
          className="w-full"
          disabled={isSubmitting}
          aria-busy={isSubmitting}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Creating account...</span>
            </>
          ) : (
            "Create account"
          )}
        </Button>
      </form>

      <OAuthButtons callbackUrl={safeCallbackUrl} />

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={loginHref}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
