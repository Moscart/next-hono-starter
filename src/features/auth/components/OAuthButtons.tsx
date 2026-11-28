"use client";

import * as React from "react";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { OAuthProviderId } from "@/config/auth.config";
import { authClient } from "@/features/auth/auth-client";
import { useAuthProviders } from "@/features/auth/hooks";
import { sanitizeCallbackUrl } from "@/features/auth/safe-redirect";

interface OAuthButtonsProps {
  callbackUrl?: string;
}

function ProviderIcon({ providerId }: { providerId: OAuthProviderId }) {
  if (providerId === "google") {
    return (
      <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M21.35 11.1h-9.17v2.92h5.27c-.23 1.49-1.72 4.37-5.27 4.37-3.17 0-5.76-2.63-5.76-5.89s2.59-5.89 5.76-5.89c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.08 14.69 3.2 12.18 3.2 7.03 3.2 2.86 7.37 2.86 12.5s4.17 9.3 9.32 9.3c5.38 0 8.95-3.78 8.95-9.11 0-.61-.07-1.08-.15-1.59Z"
        />
      </svg>
    );
  }

  return (
    <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-1.05-.01-1.9-2.78.62-3.37-1.21-3.37-1.21-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.05 1.53 1.05.9 1.57 2.35 1.12 2.92.85.09-.66.35-1.12.64-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.31.1-2.73 0 0 .84-.27 2.75 1.05A9.35 9.35 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.42.2 2.47.1 2.73.64.72 1.03 1.64 1.03 2.76 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.22 10.22 0 0 0 22 12.23C22 6.58 17.52 2 12 2Z"
      />
    </svg>
  );
}

/**
 * Dynamically renders OAuth sign-in buttons only for active providers configured on the server.
 */
export function OAuthButtons({ callbackUrl }: OAuthButtonsProps) {
  const { data, isPending } = useAuthProviders();
  const [loadingProvider, setLoadingProvider] =
    useState<OAuthProviderId | null>(null);

  if (isPending || !data?.oauth.length) {
    return null;
  }

  const safeCallbackUrl = sanitizeCallbackUrl(callbackUrl);

  async function handleSocialSignIn(providerId: OAuthProviderId) {
    setLoadingProvider(providerId);
    try {
      const { error } = await authClient.signIn.social({
        provider: providerId,
        callbackURL: safeCallbackUrl,
      });
      if (error) {
        toast.error(error.message ?? "Unable to sign in with provider");
        setLoadingProvider(null);
      }
    } catch {
      toast.error("Unable to start OAuth sign in. Please try again.");
      setLoadingProvider(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="relative flex items-center gap-3">
        <Separator className="flex-1" />
        <span className="text-xs text-muted-foreground uppercase">
          Or continue with
        </span>
        <Separator className="flex-1" />
      </div>

      <div className="grid gap-2">
        {data.oauth.map((provider) => {
          const isLoading = loadingProvider === provider.id;
          return (
            <Button
              key={provider.id}
              type="button"
              variant="outline"
              className="w-full"
              disabled={loadingProvider !== null}
              onClick={() => void handleSocialSignIn(provider.id)}
            >
              {isLoading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <ProviderIcon providerId={provider.id} />
              )}
              <span>Continue with {provider.name}</span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}
