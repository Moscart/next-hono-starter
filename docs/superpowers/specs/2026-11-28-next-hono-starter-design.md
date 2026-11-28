# `next-hono-starter` Design Specification

**Date:** 2026-11-28
**Status:** Draft for approval

## 1. Intent & Why

`next-hono-starter` is a reusable, single-repository full-stack boilerplate built on Next.js 16, Hono, PostgreSQL + Drizzle ORM, Better Auth, TanStack Query, and shadcn/ui. It is designed to launch both **multi-tenant B2B SaaS** applications and **single-tenant (global) client projects**, with or without **Hybrid RBAC**.

Rather than maintaining separate repositories or long-lived Git branches (which cause dependency drift and recurring merge conflicts), `main` is the **Single Source of Truth** shipping in its complete configuration (**Multi-Tenant + Hybrid RBAC**). Within the first 10 minutes after cloning for a new project, a developer runs a single setup/strip command to choose which optional modules to keep or remove, yielding a clean, type-safe codebase with zero dead code or unused database tables.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals

1. **Single Repo, 4 Clean Output Modes** produced from `main`:
   - **Mode 1 (Full — default `main`):** Multi-Tenant + Hybrid RBAC.
   - **Mode 2 (Multi-Tenant Simple):** Multi-Tenant without custom RBAC (`pnpm strip:rbac`).
   - **Mode 3 (Global + RBAC):** Single-Tenant with Global Hybrid RBAC (`pnpm strip:tenant`).
   - **Mode 4 (Minimal Core):** Next.js 16 + Hono + Multi-Provider Auth only (`pnpm strip:tenant` + `pnpm strip:rbac`).
2. **Verified build & type integrity across all 4 modes:** Every mode passes `pnpm typecheck`, `pnpm lint`, and `pnpm build` after stripping, backed by an automated strip-matrix verification script.
3. **High swappability / low vendor lock-in:**
   - The Hono backend lives purely inside `src/server/` using Web Standard `Request`/`Response` with zero Next.js runtime imports. It mounts into Next.js via `src/app/api/[[...route]]/route.ts` for single-container deployment today and can be lifted into a standalone Node/Bun/Workers server later without rewriting routes or business logic.
   - Core Auth (Better Auth) is isolated behind a neutral `AuthUser` / `AuthSession` adapter contract so replacing the auth engine touches only the `auth` module.
   - Multi-Tenancy and Hybrid RBAC are custom modules owned in our Drizzle schema and services — never coupled to Better Auth's `organization` or `admin` plugins.
   - Database queries live inside per-module repositories/services, never inside route handlers or UI components.
4. **Env-driven Multi-Provider Auth:** Email/Password works out of the box. Google and GitHub OAuth auto-register conditionally when their env vars are present, and the Login/Register UI dynamically renders only enabled OAuth buttons.
5. **10-minute local onboarding:** `docker-compose.yml` for local PostgreSQL, `.env.example`, `pnpm setup` (or `pnpm strip:*`), `pnpm db:push`, `pnpm dev` — works locally without requiring SMTP/email provider setup or manual SQL bootstrapping.

### Non-Goals

- Platform-level Superadmin role/panel above tenants.
- Dummy business domain modules (e.g., placeholder `projects` or `todos` CRUD tables). The `members` and `roles` modules serve as the live end-to-end architectural blueprint.
- Subdomain (`*.app.com`) or path-slug (`/[tenantSlug]/...`) multi-tenant routing as the default.
- Ownership transfer or multi-owner workspaces in v1 (single immutable workspace owner).
- Billing/payments, S3/object storage, or outbound email delivery (only optional pluggable hook points where relevant).
- Publishing an external `create-*` npm CLI scaffolder package.

### Anti-Goals

- Stripping `tenant` breaks Global RBAC or leaves orphan `tenantId` columns, broken imports, or tenant-only permissions behind.
- Stripping `rbac` — or disabling `features.rbacEnabled` at runtime — leaves tenant administration unprotected (regular members able to delete workspaces or kick owners).
- Non-auth modules import Better Auth internals directly.
- `pnpm build` fails under Next.js 16 `cacheComponents: true` due to un-suspended `cookies()`/`headers()` reads in Server Components or top-level layout awaits.
- `pnpm build` or `docker build` fails when runtime secrets (`DATABASE_URL`, `BETTER_AUTH_SECRET`) are absent at build time.

## 3. Workspace & Platform Constraints

- Preserve the existing repository foundation:
  - Next.js `16.4.6` (`output: "standalone"`, `cacheComponents: true`, `partialPrefetching: true`, `reactCompiler: true`, Turbopack + `@tailwindcss/turbopack` 4.3.5).
  - React `19.3.1`, TypeScript `strict: true`, path alias `@/*` -> `./src/*`, `pnpm@12.23.0`.
  - ESLint 9 flat config, Prettier + `prettier-plugin-tailwindcss`, Husky (`pre-commit`: lint-staged + `tsc --noEmit`; `pre-push`: `pnpm build`), multi-stage standalone `Dockerfile` (`node:24.13.0-slim`).
- **Next.js 16 compliance:**
  - Use `src/proxy.ts` (not deprecated `middleware.ts`) exclusively for lightweight optimistic session-cookie redirects on protected routes. Never query the database in `proxy.ts`; authoritative auth and authorization happen in Hono middleware and Server Components/DAL.
  - Under `cacheComponents: true`, every Server Component reading `cookies()` or `headers()` must sit behind a `<Suspense>` boundary and must not block a layout at the top level.
- **Build-time env safety:** `src/config/env.ts` and `src/db/index.ts` must validate required runtime env vars lazily (skipping strict throws when `NEXT_PHASE === "phase-production-build"` or `SKIP_ENV_VALIDATION=1`) so `docker build` and `.husky/pre-push` (`pnpm build`) succeed cleanly without runtime secrets.

## 4. Decided Tech Stack

| Layer                         | Choice                                                        | Notes                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **API & RPC**                 | Hono v4 + Hono RPC (`hc<AppType>`) + `@hono/zod-validator`    | Mounted via `src/app/api/[[...route]]/route.ts` (`hono/vercel` `handle(app)` exporting `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`). |
| **Database & ORM**            | PostgreSQL + Drizzle ORM (`drizzle-orm`, `pg`, `drizzle-kit`) | Local `docker-compose.yml` for PostgreSQL 17; modular TS schema files in `src/db/schema/`.                                                  |
| **Core Auth**                 | Better Auth (`better-auth`)                                   | Drizzle `pg` adapter; Email/Password + env-driven Google/GitHub OAuth; mounted at `/api/auth/*`.                                            |
| **Validation & Client State** | Zod + TanStack Query (`@tanstack/react-query`)                | Shared Zod schemas for env, Hono validators, and forms; TanStack Query over typed Hono RPC client.                                          |
| **UI**                        | shadcn/ui on Tailwind CSS v4                                  | Copy-owned primitives in `src/components/ui/`.                                                                                              |
| **Tests & Tooling**           | Vitest + `tsx`                                                | Unit/integration tests and TypeScript setup/strip/seed scripts.                                                                             |

## 5. Architecture & Module Boundaries

### Feature-First Directory Layout

```text
src/
├── app/
│   ├── api/[[...route]]/route.ts     # Thin Hono adapter (GET/POST/PUT/PATCH/DELETE/OPTIONS)
│   ├── (auth)/
│   │   ├── layout.tsx
│   │   ├── login/page.tsx
│   │   └── register/page.tsx
│   ├── (dashboard)/
│   │   ├── layout.tsx                # Static shell + <Suspense> around dynamic session/switcher/nav
│   │   ├── dashboard/page.tsx        # Overview (onboarding card if 0 tenants in multi-tenant mode)
│   │   └── settings/
│   │       ├── layout.tsx            # Settings navigation (Profile, Members [tenant], Roles [rbac])
│   │       ├── page.tsx              # Personal profile (always present, requireAuth only)
│   │       ├── members/page.tsx      # [@strip:tenant] Workspace members & invite links
│   │       └── roles/page.tsx        # [@strip:rbac] Tabs: Roles & Permissions + Role Assignments
│   ├── invite/[token]/page.tsx       # [@strip:tenant] Accept workspace invitation
│   ├── globals.css
│   ├── layout.tsx                    # Root layout + QueryProvider + Toaster
│   └── page.tsx                      # Starter landing page linking to /login, /register, /dashboard
├── proxy.ts                          # Next.js 16 optimistic session-cookie redirect for /dashboard & /settings
├── config/
│   ├── env.ts                        # Zod-validated env config (build-safe)
│   ├── auth.config.ts                # Env-driven OAuth provider registry
│   └── features.ts                   # [@strip:rbac] Runtime feature flags ({ rbacEnabled })
├── shared/
│   ├── types/auth.ts                 # Neutral AuthUser & AuthSession contracts
│   ├── permissions.ts                # [@strip:rbac] Hardcoded PERMISSIONS + UI metadata (tenant perms inside @strip:tenant)
│   └── schemas/                      # Shared Zod schemas split per module (auth, tenant [@strip:tenant], rbac [@strip:rbac])
├── db/
│   ├── index.ts                      # Lazy-initialized pg Pool + Drizzle db instance
│   ├── seed.ts                       # Idempotent seed script (adapts cleanly when tenant/rbac stripped)
│   └── schema/
│       ├── index.ts                  # Schema barrel (marked seams for tenant & rbac)
│       ├── auth.schema.ts            # Better Auth tables (users, sessions, accounts, verifications)
│       ├── tenant.schema.ts          # [@strip:tenant] tenants, tenant_members, tenant_invitations
│       └── rbac.schema.ts            # [@strip:rbac] roles, role_permissions, user_roles (tenantId inside @strip:tenant)
├── lib/
│   ├── api-client.ts                 # Typed Hono RPC client `hc<AppType>()`
│   ├── query-client.ts               # TanStack Query client + Provider
│   └── utils.ts                      # shadcn `cn()` helper
├── components/ui/                    # shadcn/ui primitives
├── features/
│   ├── auth/                         # Core: Better Auth client, LoginForm, RegisterForm, OAuthButtons, UserMenu, useMe/useSession
│   ├── tenant/                       # [@strip:tenant] TenantSwitcher, CreateTenantDialog, MembersTable, InviteDialog, AcceptInviteView, hooks
│   └── rbac/                         # [@strip:rbac] <Can />, usePermissions, RolesTab (CRUD + permission matrix), AssignmentsTab, hooks
└── server/
    ├── app.ts                        # Hono entry point (/api basePath, error handler, module mounts, exports AppType)
    ├── types.ts                      # Hono Env context variables (user, session, [@strip:tenant] tenant/membership)
    ├── middleware/
    │   ├── auth.middleware.ts        # sessionMiddleware + requireAuth()
    │   ├── tenant.middleware.ts      # [@strip:tenant] requireTenant() + requireTenantRole()
    │   └── rbac.middleware.ts        # [@strip:rbac] requirePermission(permission, options?)
    └── modules/
        ├── health/                   # GET /api/health
        ├── auth/                     # auth.ts, auth.adapter.ts, auth.routes.ts (/api/auth/*, /api/auth-config/providers, /api/me)
        ├── tenant/                   # [@strip:tenant] tenant.routes.ts, tenant.service.ts, tenant.repository.ts
        └── rbac/                     # [@strip:rbac] rbac.routes.ts, rbac.service.ts, rbac.repository.ts
scripts/
├── lib/strip-engine.ts               # Pure deterministic marker processor, file remover, package.json updater
├── strip-tenant.ts                   # `pnpm strip:tenant`
├── strip-rbac.ts                     # `pnpm strip:rbac`
├── setup.ts                          # `pnpm setup` interactive + flag-driven wizard
└── verify-strip.ts                   # `pnpm verify:strip` 4-mode verification harness
```

### Core Auth & Env-Driven Providers

- **Pure HTTP Auth in `src/server/` (our call):** Do NOT register Better Auth's `nextCookies()` plugin inside `src/server/modules/auth/auth.ts` (it imports `next/headers`, which would break `src/server/` standalone liftability). All auth mutations (sign up, sign in, sign out, OAuth) run through Better Auth's HTTP client against `/api/auth/*` mounted in Hono, setting cookies via standard `Set-Cookie` headers. Next.js Server Components only read sessions by forwarding `await headers()` into `authAdapter.getSessionFromHeaders(headers)`.
- **Env-Driven Providers (`src/config/auth.config.ts`):**
  - Email/Password is always enabled (email verification off by default, with a documented pluggable hook for adding SMTP/Resend later).
  - Google OAuth is auto-registered iff both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are non-empty.
  - GitHub OAuth is auto-registered iff both `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are non-empty.
  - `GET /api/auth-config/providers` exposes `{ emailPassword: true, oauth: Array<{ id: string; name: string }> }` (never secrets) so Login/Register pages automatically render only active provider buttons.
- **Neutral Auth Boundary:** `src/shared/types/auth.ts` defines `AuthUser` (`id`, `email`, `name`, `image`) and `AuthSession` (`id`, `userId`, `expiresAt`). `src/server/modules/auth/auth.adapter.ts` maps Better Auth session results into those types; `authMiddleware` attaches only those neutral objects to Hono Context.
- **Session Bootstrap (`GET /api/me`):** Behind `requireAuth()`, returns:
  - Always: `{ user }`.
  - With `tenant`: `{ tenants, activeTenant, membership }` (auto-falls back to the user's first tenant when `active_tenant_id` cookie is missing or stale).
  - With `rbac`: `{ rbacEnabled, roles, permissions }` (resolved for `activeTenant.id` in Mode 1, or globally in Mode 3).

### Multi-Tenancy Model (`@strip:tenant`)

- **Identification & Routing (decided):** Flat App Router routes (`/dashboard`, `/settings`, `/settings/members`, `/settings/roles`). Active tenant is resolved by `requireTenant()` from the `X-Tenant-Id` request header (fallback: `active_tenant_id` HTTP cookie), verified against `tenant_members` in PostgreSQL, and stored in Hono Context as `tenant` and `membership`.
- **Single-Owner Model (decided):** Each workspace has a single immutable `owner` (its creator). Ownership transfer and multi-owner promotion are out of scope for v1.
- **Tables (`src/db/schema/tenant.schema.ts`):**
  - `tenants`: `id`, `name`, `slug` (unique), `createdByUserId` (FK -> `users.id`), `createdAt`, `updatedAt`.
  - `tenant_members`: `id`, `tenantId` (FK cascade), `userId` (FK cascade), `role`, `createdAt`, unique `(tenantId, userId)`.
    - **Role values (our call):** In Mode 1 (RBAC present), `role` is `"owner" | "member"` — non-owner permissions come solely from Hybrid RBAC `user_roles` so there is never a confusing duplicate "Admin" selector. When `strip:rbac` runs (Mode 2), a `@strip:rbac:fallback` widens `role` to `"owner" | "admin" | "member"` so Mode 2 keeps a clean 3-tier authorization model (`owner` > `admin` > `member`).
  - `tenant_invitations`: `id`, `tenantId` (FK cascade), `email`, `token` (unique, cryptographically random), `invitedByUserId` (FK -> `users.id`), `expiresAt`, `acceptedAt`, `createdAt`, plus:
    - `@strip:rbac`: `rbacRoleId` (nullable FK -> `roles.id`, `onDelete: "set null"`).
    - `@strip:rbac:fallback`: `memberRole` (`"admin" | "member"`, default `"member"`).
- **Onboarding & Switching:**
  - Users with zero tenants see a "Create your first workspace" card on `/dashboard` (no automatic personal workspace creation, so invited users land cleanly in the invited tenant).
  - Creating a workspace inserts the creator as `owner`, sets the `active_tenant_id` cookie, and (when RBAC is present) seeds default tenant system roles (`Admin`, `Member`).
  - `<TenantSwitcher />` switches active workspaces via `POST /api/tenants/active` (sets `active_tenant_id` cookie) and invalidates TanStack Query caches.
- **Invitations (`/invite/[token]`):**
  - Creating an invite stores an email-bound expiring token and returns a shareable `/invite/[token]` link with one-click copy (no SMTP required; optional hook point for email delivery).
  - Unauthenticated visitors to `/invite/[token]` are directed to `/login?callbackUrl=/invite/[token]` or `/register?email=<email>&callbackUrl=/invite/[token]`.
  - Authenticated visitors whose email matches the invite accept it via `POST /api/tenants/invitations/:token/accept`, join `tenant_members`, receive `rbacRoleId` (or the tenant's default `Member` role in Mode 1), update `active_tenant_id`, and redirect to `/dashboard`.

### Hybrid RBAC Model (`@strip:rbac`)

- **Runtime Flag (`src/config/features.ts` — our call):** Exports `features = { rbacEnabled }` defaulting to `true`, overridable via `RBAC_ENABLED=false` in `.env` (validated in `env.ts`).
- **Hardcoded Permissions (`src/shared/permissions.ts` — our call on catalog scope):** Contains ONLY actively enforced permissions (no unwired placeholder permissions; personal profile `/settings` uses `requireAuth()` only):
  - Always present with RBAC:
    - `role:read` — view roles & permissions
    - `role:manage` — create, edit, delete custom roles
    - `user:read` — list assignable users/members in Role Assignments
    - `user_role:assign` — assign or revoke RBAC roles
  - Inside `@strip:tenant` markers (removed automatically in Mode 3):
    - `tenant:update` — update workspace name/details
    - `tenant:delete` — delete workspace (owner-only by default)
    - `member:read` — view workspace members & pending invites
    - `member:invite` — create/revoke member invitations
    - `member:remove` — remove workspace members (cannot remove `owner`)
- **Database Schema (`src/db/schema/rbac.schema.ts`):**
  - `roles`: `id`, `name`, `slug`, `description`, `isSystem` (boolean — protects built-in `Admin`/`Member` from deletion), `createdAt`, `updatedAt`, plus `@strip:tenant` `tenantId` (FK -> `tenants.id` cascade). Unique `(tenantId, slug)` with tenant; `@strip:tenant:fallback` unique `(slug)` in Mode 3.
  - `role_permissions`: `roleId` (FK -> `roles.id` cascade), `permission` (text), composite PK `(roleId, permission)`.
  - `user_roles`: `userId` (FK -> `users.id` cascade), `roleId` (FK -> `roles.id` cascade), `assignedAt`, plus `@strip:tenant` `tenantId` (FK -> `tenants.id` cascade). Composite PK `(userId, roleId, tenantId)` with tenant; `@strip:tenant:fallback` composite PK `(userId, roleId)` in Mode 3.
- **Seeded Roles & Privilege-Escalation Guard (our call):**
  - **Mode 1 (per-tenant seed on workspace creation):** `Admin` receives all permissions _except_ `tenant:delete` (kept owner-only by default); `Member` receives `member:read`, `role:read`, `user:read`.
  - **Mode 3 (Global + RBAC first-user bootstrap + `pnpm db:seed`):** Global `Admin` receives all global RBAC permissions (`role:read`, `role:manage`, `user:read`, `user_role:assign`); `Member` receives `role:read`, `user:read`. When the very first user registers in Mode 3 (via Better Auth `databaseHooks.user.create.after`, wrapped in `@strip:tenant:fallback`), default global roles are ensured and `Admin` is assigned to that first user; subsequent users receive `Member`.
  - **Privilege-escalation guard:** A non-owner user creating or updating a role cannot grant a permission they do not hold themselves (and cannot modify/remove a tenant `owner`).
- **Authorization Middleware (`requirePermission(permission, options?)` — our call on `rbacEnabled = false` safety):**
  1. Requires authenticated `user` (`401`).
  2. When mounted on tenant-scoped routes (`tenant` present): requires `tenant` & `membership` (`400`/`403`). If `membership.role === "owner"`, allow immediately (`next()`).
  3. If `!features.rbacEnabled`:
     - On tenant-scoped routes: enforce `options.fallbackTenantRoles` (default `["owner"]` for mutations, `["owner", "member"]` for read-only views) — preventing regular members from deleting workspaces or removing members when RBAC is toggled off.
     - On global routes (Mode 3): pass through (`next()`).
     - RBAC management endpoints (`/api/rbac/*`) return `403` (`RBAC_DISABLED`) when `!features.rbacEnabled`, and the UI hides the Roles settings link (showing a clear disabled notice if `/settings/roles` is visited directly).
  4. Otherwise, resolve effective permissions from DB (`tenant.id` in Mode 1, global in Mode 3) and throw `403` if `permission` is absent.
- **Mode 2 (Multi-Tenant without RBAC) Fallback:** Tenant routes swap `requirePermission(...)` for `requireTenantRole(...)` via `@strip:rbac:fallback` (`"owner"` only for `tenant:delete` and changing member roles; `"owner" | "admin"` for `tenant:update`, `member:invite`, `member:remove`; any member for `member:read`).
- **Unified Roles & Role Assignments UI (`/settings/roles` — decided):**
  - **Tab 1 — Roles & Permissions:** CRUD custom roles with grouped permission checkboxes generated from `PERMISSIONS` metadata. System roles cannot be deleted.
  - **Tab 2 — Role Assignments (consistent across Mode 1 & Mode 3):** Backed by `GET /api/rbac/assignments` and `PUT /api/rbac/assignments/:userId`:
    - In **Mode 1**, queries strictly join `tenant_members` for `ctx.tenant.id` (never leaking users from other tenants; workspace owner shown with Owner badge).
    - In **Mode 3** (`@strip:tenant:fallback`), queries global `users` + `user_roles`, providing full Global RBAC assignment without needing a separate `/settings/users` route.
- **Frontend Guard (`<Can permission="..." fallback={...} />`):** Reads `useMe()`. Pass-through when `!rbacEnabled` or `membership.role === "owner"` (Mode 1); otherwise checks `permissions.includes(permission)`. Pure UI convenience — never replaces server-side checks.

### Strip Engine & 10-Minute Setup (`scripts/`)

- **Deterministic Marker Syntax:**
  - TS/JS files:
    - Block removal: `// @strip:<module>:start` ... `// @strip:<module>:end`
    - Block replacement: `// @strip:<module>:start` ... `// @strip:<module>:fallback` followed by `// `-prefixed fallback lines ... `// @strip:<module>:end` (uncommented cleanly when `<module>` is stripped).
  - TSX JSX regions: `{/* @strip:<module>:start */}` ... `{/* @strip:<module>:end */}` (with optional `{/* @strip:<module>:fallback */}` block).
  - Nested markers are disallowed; the engine validates balanced start/end markers and fails fast with file + line number on malformed markers.
- **CLI Scripts:**
  - `pnpm setup` (`scripts/setup.ts`): Interactive wizard (plus non-interactive flags `--name <pkg>`, `--no-tenant`, `--no-rbac`, `--keep-scripts`). Updates `package.json` `"name"`, strips unselected modules, removes obsolete scripts from `package.json`, and deletes `scripts/` (unless `--keep-scripts`).
  - `pnpm strip:tenant` and `pnpm strip:rbac`: Standalone strip commands backed by the same engine; each removes its own script from `package.json` and deletes `scripts/` once no strip scripts remain.
  - `pnpm verify:strip`: Maintainer verification harness (removed by `setup`/strip cleanup) that copies the repo into temp workspaces for all 4 modes, runs strip commands, and verifies marker integrity + `tsc --noEmit` + `eslint` (plus optional `--build` flag to run `next build`).

## 6. Left to the Builder

- Visual design, layout polish, spacing, and shadcn/ui component composition across Landing, Auth, Dashboard, Profile Settings, Members, Roles, and Invite pages (clean, accessible, responsive, dark-mode compatible).
- ID generation utility for custom tables (e.g., `crypto.randomUUID()` as `text` PKs to match Better Auth's `text` user IDs consistently).
- Consistent Hono JSON error response envelope (e.g., `{ error: { code, message, details? } }`) and HTTP status mapping.
- Internal structure of Vitest unit/integration tests and seed script idempotency details.
- Exact `docker-compose.yml` PostgreSQL service configuration and `.env.example` documentation comments.
