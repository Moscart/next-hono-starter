"use client";

import * as React from "react";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  Check,
  ChevronsUpDown,
  Loader2,
  Plus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/features/auth/hooks";
import { useSwitchTenant } from "@/features/tenant/hooks";
import { ApiClientError } from "@/lib/api-client";
import { CreateTenantDialog } from "./CreateTenantDialog";

/**
 * Header workspace switcher that displays the active tenant, switches tenants,
 * and opens the create-workspace dialog.
 */
export function TenantSwitcher() {
  const router = useRouter();
  const { data, isPending } = useMe();
  const switchTenant = useSwitchTenant();
  const [createOpen, setCreateOpen] = useState(false);

  if (isPending) {
    return <Skeleton className="h-9 w-44 rounded-md" />;
  }

  if (!data?.user) {
    return null;
  }

  const tenants = data.tenants;
  const activeTenant = data.activeTenant ?? tenants[0] ?? null;

  async function handleSelectTenant(tenantId: string, tenantName: string) {
    if (tenantId === activeTenant?.id || switchTenant.isPending) {
      return;
    }

    try {
      await switchTenant.mutateAsync(tenantId);
      toast.success(`Switched to "${tenantName}"`);
      router.refresh();
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Unable to switch workspace";
      toast.error(message);
    }
  }

  if (tenants.length === 0) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setCreateOpen(true)}
          className="gap-1.5"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>Create workspace</span>
        </Button>
        <CreateTenantDialog open={createOpen} onOpenChange={setCreateOpen} />
      </>
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 max-w-52 justify-between gap-2 px-2.5"
            disabled={switchTenant.isPending}
          >
            <span className="flex min-w-0 items-center gap-2">
              {switchTenant.isPending ? (
                <Loader2
                  className="size-4 shrink-0 animate-spin text-muted-foreground"
                  aria-hidden="true"
                />
              ) : (
                <Building2
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              )}
              <span className="sr-only">Workspace: </span>
              <span className="truncate font-medium">
                {activeTenant?.name ?? "Select workspace"}
              </span>
            </span>
            <ChevronsUpDown
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {tenants.map((tenant) => {
            const isActive = tenant.id === activeTenant?.id;
            return (
              <DropdownMenuItem
                key={tenant.id}
                onSelect={() => {
                  void handleSelectTenant(tenant.id, tenant.name);
                }}
                className="justify-between gap-2"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Building2
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="truncate">{tenant.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {tenant.role}
                  </Badge>
                  {isActive ? (
                    <Check className="size-4 text-primary" aria-hidden="true" />
                  ) : null}
                </span>
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              setCreateOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Create workspace</span>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings/members">
              <Users className="size-4" aria-hidden="true" />
              <span>Workspace &amp; members</span>
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <CreateTenantDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}
