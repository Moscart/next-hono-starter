import crypto from "node:crypto";
// @strip:rbac:start
import { getFeatures } from "@/config/features";
import { rbacRepository } from "@/server/modules/rbac/rbac.repository";
import { rbacService } from "@/server/modules/rbac/rbac.service";
import type { Permission } from "@/shared/permissions";
// @strip:rbac:end
import type { TenantMemberRole } from "@/db/schema/tenant.schema";
import { AppError } from "@/server/errors";
import type { MembershipContext, TenantContext } from "@/server/types";
import type {
  CreateInvitationInput,
  CreateTenantInput,
  UpdateTenantInput,
} from "@/shared/schemas/tenant.schema";
import type { AuthUser } from "@/shared/types/auth";
import {
  tenantRepository,
  type TenantInvitationDetail,
  type TenantMemberDetail,
  type TenantMembershipRecord,
  type TenantRecord,
  type TenantRepository,
} from "./tenant.repository";

const INVITATION_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SLUG_ATTEMPTS = 6;

export interface UserTenantSummary extends TenantRecord {
  role: TenantMemberRole;
}

export interface MeTenantState {
  tenants: UserTenantSummary[];
  activeTenant: TenantRecord | null;
  membership: MembershipContext | null;
}

export type GetMeTenantStateFn = (
  userId: string,
  requestedTenantId?: string,
) => Promise<MeTenantState>;

export interface InvitationPreview {
  tenant: {
    name: string;
    slug: string;
  };
  email: string;
  status: "pending" | "accepted" | "expired";
  expiresAt: Date;
  acceptedAt: Date | null;
}

/**
 * Optional outbound notification hook invoked after an invitation record is persisted.
 * Plug an email provider (e.g., Resend, SMTP, Postmark) here without changing route or DB logic.
 */
export type OnInvitationCreatedHook = (payload: {
  invitation: TenantInvitationDetail;
  tenant: TenantContext;
  invitedByUserId: string;
  invitePath: string;
}) => Promise<void> | void;

// @strip:rbac:start
export interface TenantServiceRbacHooks {
  seedDefaultTenantRoles: (tenantId: string) => Promise<unknown>;
  assignDefaultTenantMemberRole: (
    userId: string,
    tenantId: string,
    preferredRoleId?: string | null,
  ) => Promise<unknown>;
  findRoleById: (
    roleId: string,
    tenantId: string,
  ) => Promise<{ id: string; permissions: Permission[] } | null>;
  getUserPermissions: (
    userId: string,
    tenantId?: string,
  ) => Promise<Permission[]>;
  isRbacEnabled?: () => boolean;
}
// @strip:rbac:end

export interface TenantServiceDeps {
  // @strip:rbac:start
  rbacHooks?: TenantServiceRbacHooks;
  // @strip:rbac:end
  onInvitationCreated?: OnInvitationCreatedHook;
  now?: () => Date;
}

function slugifyTenantName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return base.length >= 2 ? base : "workspace";
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const record = error as { code?: unknown; cause?: unknown };
  if (record.code === "23505") {
    return true;
  }
  if (record.cause && typeof record.cause === "object") {
    const cause = record.cause as { code?: unknown };
    return cause.code === "23505";
  }
  return false;
}

function toMembershipContext(
  membership: TenantMembershipRecord,
): MembershipContext {
  return {
    id: membership.id,
    tenantId: membership.tenantId,
    userId: membership.userId,
    role: membership.role,
  };
}

/**
 * Creates the multi-tenant domain service handling workspaces, memberships,
 * active-tenant state for `/api/me`, and token-based invitations.
 */
export function createTenantService(
  repo: TenantRepository = tenantRepository,
  deps: TenantServiceDeps = {},
) {
  const now = deps.now ?? (() => new Date());
  // @strip:rbac:start
  const rbacHooks: TenantServiceRbacHooks = deps.rbacHooks ?? {
    seedDefaultTenantRoles: rbacService.seedDefaultTenantRoles,
    assignDefaultTenantMemberRole: rbacService.assignDefaultTenantMemberRole,
    findRoleById: (roleId, tenantId) =>
      rbacRepository.findRoleById(roleId, tenantId),
    getUserPermissions: rbacService.getUserPermissions,
    isRbacEnabled: () => getFeatures().rbacEnabled,
  };
  // @strip:rbac:end

  const service = {
    async getMembershipContext(userId: string, tenantId: string) {
      return repo.findTenantAndMembership(userId, tenantId);
    },

    async getMeTenantState(
      userId: string,
      requestedTenantId?: string,
    ): Promise<MeTenantState> {
      const items = await repo.listUserTenants(userId);
      if (items.length === 0) {
        return {
          tenants: [],
          activeTenant: null,
          membership: null,
        };
      }

      const selected =
        (requestedTenantId
          ? items.find((item) => item.tenant.id === requestedTenantId)
          : undefined) ?? items[0]!;

      return {
        tenants: items.map((item) => ({
          ...item.tenant,
          role: item.membership.role,
        })),
        activeTenant: selected.tenant,
        membership: toMembershipContext(selected.membership),
      };
    },

    async listUserTenants(userId: string): Promise<UserTenantSummary[]> {
      const items = await repo.listUserTenants(userId);
      return items.map((item) => ({
        ...item.tenant,
        role: item.membership.role,
      }));
    },

    async createTenant(
      userId: string,
      input: CreateTenantInput,
    ): Promise<{ tenant: TenantRecord; membership: TenantMembershipRecord }> {
      let created: {
        tenant: TenantRecord;
        membership: TenantMembershipRecord;
      } | null = null;

      if (input.slug) {
        const existing = await repo.findTenantBySlug(input.slug);
        if (existing) {
          throw AppError.conflict(
            "TENANT_SLUG_TAKEN",
            "A workspace with this slug already exists",
          );
        }

        try {
          created = await repo.createTenantWithOwner({
            name: input.name,
            slug: input.slug,
            createdByUserId: userId,
          });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw AppError.conflict(
              "TENANT_SLUG_TAKEN",
              "A workspace with this slug already exists",
            );
          }
          throw error;
        }
      } else {
        const baseSlug = slugifyTenantName(input.name);
        for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
          const candidateSlug =
            attempt === 0
              ? baseSlug
              : `${baseSlug}-${crypto.randomBytes(3).toString("hex")}`;

          if (attempt === 0) {
            const existing = await repo.findTenantBySlug(candidateSlug);
            if (existing) {
              continue;
            }
          }

          try {
            created = await repo.createTenantWithOwner({
              name: input.name,
              slug: candidateSlug,
              createdByUserId: userId,
            });
            break;
          } catch (error) {
            if (isUniqueViolation(error)) {
              continue;
            }
            throw error;
          }
        }

        if (!created) {
          throw AppError.conflict(
            "TENANT_SLUG_TAKEN",
            "Could not allocate a unique workspace slug, please try again",
          );
        }
      }

      // @strip:rbac:start
      await rbacHooks.seedDefaultTenantRoles(created.tenant.id);
      // @strip:rbac:end

      return created;
    },

    async switchActiveTenant(userId: string, tenantId: string) {
      const resolved = await repo.findTenantAndMembership(userId, tenantId);
      if (!resolved) {
        throw AppError.forbidden(
          "Membership required for this workspace",
          "NOT_TENANT_MEMBER",
        );
      }

      return resolved;
    },

    async updateTenant(
      tenantId: string,
      input: UpdateTenantInput,
    ): Promise<TenantRecord> {
      const updated = await repo.updateTenant(tenantId, { name: input.name });
      if (!updated) {
        throw AppError.notFound("Workspace not found", "TENANT_NOT_FOUND");
      }
      return updated;
    },

    async deleteTenant(
      tenantId: string,
    ): Promise<{ success: true; tenantId: string }> {
      const deleted = await repo.deleteTenant(tenantId);
      if (!deleted) {
        throw AppError.notFound("Workspace not found", "TENANT_NOT_FOUND");
      }
      return { success: true, tenantId };
    },

    async listMembers(tenantId: string): Promise<TenantMemberDetail[]> {
      return repo.listMembers(tenantId);
    },

    async removeMember(
      tenantId: string,
      targetUserId: string,
    ): Promise<{ success: true; userId: string }> {
      const targetMembership = await repo.findMembership(
        targetUserId,
        tenantId,
      );
      if (!targetMembership) {
        throw AppError.notFound(
          "Workspace member not found",
          "TENANT_MEMBER_NOT_FOUND",
        );
      }

      if (targetMembership.role === "owner") {
        throw AppError.forbidden(
          "Cannot remove the workspace owner",
          "CANNOT_REMOVE_OWNER",
        );
      }

      const removed = await repo.removeMember(tenantId, targetUserId);
      if (!removed) {
        throw AppError.notFound(
          "Workspace member not found",
          "TENANT_MEMBER_NOT_FOUND",
        );
      }

      return { success: true, userId: targetUserId };
    },

    // @strip:rbac:start
    // @strip:rbac:fallback
    // async updateMemberRole(
    //   tenantId: string,
    //   targetUserId: string,
    //   role: "admin" | "member",
    // ): Promise<TenantMemberDetail> {
    //   const targetMembership = await repo.findMembership(
    //     targetUserId,
    //     tenantId,
    //   );
    //   if (!targetMembership) {
    //     throw AppError.notFound(
    //       "Workspace member not found",
    //       "TENANT_MEMBER_NOT_FOUND",
    //     );
    //   }
    //
    //   if (targetMembership.role === "owner") {
    //     throw AppError.forbidden(
    //       "Cannot change the role of the workspace owner",
    //       "CANNOT_MODIFY_OWNER_ROLE",
    //     );
    //   }
    //
    //   const updated = await repo.updateMemberRole(tenantId, targetUserId, role);
    //   if (!updated) {
    //     throw AppError.notFound(
    //       "Workspace member not found",
    //       "TENANT_MEMBER_NOT_FOUND",
    //     );
    //   }
    //
    //   return updated;
    // },
    // @strip:rbac:end

    async listInvitations(tenantId: string): Promise<TenantInvitationDetail[]> {
      return repo.listInvitations(tenantId);
    },

    async createInvitation(
      tenant: TenantContext,
      actor: { userId: string; role: TenantMemberRole },
      input: CreateInvitationInput,
    ): Promise<TenantInvitationDetail> {
      const normalizedEmail = input.email.trim().toLowerCase();
      const alreadyMember = await repo.isMemberByEmail(
        tenant.id,
        normalizedEmail,
      );
      if (alreadyMember) {
        throw AppError.conflict(
          "ALREADY_TENANT_MEMBER",
          "This user is already a member of the workspace",
        );
      }

      // @strip:rbac:start
      if (input.rbacRoleId) {
        const targetRole = await rbacHooks.findRoleById(
          input.rbacRoleId,
          tenant.id,
        );
        if (!targetRole) {
          throw AppError.badRequest(
            "INVALID_ROLE_ID",
            "Specified role does not belong to this workspace",
          );
        }

        const rbacEnabled = rbacHooks.isRbacEnabled
          ? rbacHooks.isRbacEnabled()
          : true;
        if (rbacEnabled && actor.role !== "owner") {
          const heldPermissions = await rbacHooks.getUserPermissions(
            actor.userId,
            tenant.id,
          );
          const heldSet = new Set(heldPermissions);
          const missingPermissions = targetRole.permissions.filter(
            (permission) => !heldSet.has(permission),
          );
          if (missingPermissions.length > 0) {
            throw AppError.forbidden(
              "Cannot invite a member with permissions you do not hold",
              "PRIVILEGE_ESCALATION",
              { missingPermissions },
            );
          }
        }
      }
      // @strip:rbac:end

      const token = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(now().getTime() + INVITATION_EXPIRY_MS);

      const invitation = await repo.createInvitation({
        tenantId: tenant.id,
        email: normalizedEmail,
        token,
        invitedByUserId: actor.userId,
        // @strip:rbac:start
        rbacRoleId: input.rbacRoleId ?? null,
        // @strip:rbac:fallback
        // memberRole: input.memberRole ?? "member",
        // @strip:rbac:end
        expiresAt,
      });

      if (deps.onInvitationCreated) {
        await deps.onInvitationCreated({
          invitation,
          tenant,
          invitedByUserId: actor.userId,
          invitePath: `/invite/${invitation.token}`,
        });
      }

      return invitation;
    },

    async revokeInvitation(
      tenantId: string,
      invitationId: string,
    ): Promise<{ success: true; invitationId: string }> {
      const existing = await repo.findInvitationById(invitationId, tenantId);
      if (!existing) {
        throw AppError.notFound("Invitation not found", "INVITATION_NOT_FOUND");
      }

      if (existing.acceptedAt !== null) {
        throw AppError.conflict(
          "INVITATION_ALREADY_ACCEPTED",
          "Cannot revoke an invitation that has already been accepted",
        );
      }

      const deleted = await repo.deleteInvitation(invitationId, tenantId);
      if (!deleted) {
        throw AppError.notFound("Invitation not found", "INVITATION_NOT_FOUND");
      }

      return { success: true, invitationId };
    },

    async getInvitationPreview(token: string): Promise<InvitationPreview> {
      const found = await repo.findInvitationByToken(token);
      if (!found) {
        throw AppError.notFound("Invitation not found", "INVITATION_NOT_FOUND");
      }

      const { invitation, tenant } = found;
      const currentTime = now();
      let status: InvitationPreview["status"] = "pending";
      if (invitation.acceptedAt !== null) {
        status = "accepted";
      } else if (invitation.expiresAt.getTime() <= currentTime.getTime()) {
        status = "expired";
      }

      return {
        tenant: {
          name: tenant.name,
          slug: tenant.slug,
        },
        email: invitation.email,
        status,
        expiresAt: invitation.expiresAt,
        acceptedAt: invitation.acceptedAt,
      };
    },

    async acceptInvitation(
      token: string,
      user: AuthUser,
    ): Promise<{
      tenant: TenantRecord;
      membership: TenantMembershipRecord;
    }> {
      const found = await repo.findInvitationByToken(token);
      if (!found) {
        throw AppError.notFound("Invitation not found", "INVITATION_NOT_FOUND");
      }

      const { invitation, tenant } = found;
      const currentTime = now();

      if (invitation.acceptedAt !== null) {
        throw AppError.conflict(
          "INVITATION_ALREADY_ACCEPTED",
          "This invitation has already been accepted",
        );
      }

      if (invitation.expiresAt.getTime() <= currentTime.getTime()) {
        throw AppError.gone(
          "INVITATION_EXPIRED",
          "This invitation has expired",
        );
      }

      if (
        invitation.email.trim().toLowerCase() !==
        user.email.trim().toLowerCase()
      ) {
        throw AppError.forbidden(
          "This invitation was sent to a different email address",
          "INVITATION_EMAIL_MISMATCH",
        );
      }

      // @strip:rbac:start
      const memberRole: TenantMemberRole = "member";
      // @strip:rbac:fallback
      // const memberRole: TenantMemberRole = invitation.memberRole;
      // @strip:rbac:end

      const accepted = await repo.acceptInvitation({
        invitationId: invitation.id,
        tenantId: tenant.id,
        userId: user.id,
        role: memberRole,
        acceptedAt: currentTime,
      });

      if (!accepted.accepted || !accepted.membership) {
        throw AppError.conflict(
          "INVITATION_ALREADY_ACCEPTED",
          "This invitation has already been accepted",
        );
      }

      // @strip:rbac:start
      if (accepted.insertedNewMember || invitation.rbacRoleId) {
        await rbacHooks.assignDefaultTenantMemberRole(
          user.id,
          tenant.id,
          invitation.rbacRoleId,
        );
      }
      // @strip:rbac:end

      return {
        tenant,
        membership: accepted.membership,
      };
    },
  };

  return service;
}

export type TenantService = ReturnType<typeof createTenantService>;

export const tenantService = createTenantService();
