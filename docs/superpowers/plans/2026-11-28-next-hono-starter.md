# Next Hono Starter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `next-hono-starter` as a single-repo Next.js 16 + Hono + PostgreSQL/Drizzle + Better Auth + Hybrid RBAC + Multi-Tenant boilerplate that cleanly strips into all 4 modes (`full`, `no-rbac`, `no-tenant`, `core-only`).

**Architecture:** `main` ships in full Mode 1 (Multi-Tenant + Hybrid RBAC) with feature-first boundaries (`src/features/{auth,tenant,rbac}`, `src/server/modules/{health,auth,tenant,rbac}`, `src/db/schema/{auth,tenant,rbac}.schema.ts`). Hono runs purely on Web Standards in `src/server/` (mounted via `src/app/api/[[...route]]/route.ts`), Better Auth is isolated behind a neutral `AuthUser`/`AuthSession` adapter, and a deterministic marker strip engine (`scripts/lib/strip-engine.ts`) removes `tenant` and/or `rbac`.

**Tech Stack:** Next.js 16.4.6 (App Router, Turbopack, Cache Components, React Compiler), React 19.3.1, TypeScript `strict: true`, Tailwind CSS v4 + shadcn/ui, Hono v4 + RPC (`hc<AppType>`) + `@hono/zod-validator`, PostgreSQL 17 + Drizzle ORM + `pg` + `drizzle-kit`, Better Auth (Drizzle `pg` adapter with `usePlural: true`, no `nextCookies()`), Zod, TanStack Query v5, Vitest, `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-28-next-hono-starter-design.md`

## Global Constraints

- Preserve existing setup: Next.js `16.4.6` (`output: "standalone"`, `cacheComponents: true`, `partialPrefetching: true`, `reactCompiler: true`, `@tailwindcss/turbopack`), React `19.3.1`, TypeScript `strict: true`, `@/*` -> `./src/*`, `pnpm@12.23.0`, ESLint 9, Prettier + `prettier-plugin-tailwindcss`, Husky (`pre-commit`: lint-staged + `tsc --noEmit`; `pre-push`: `pnpm build`), multi-stage standalone `Dockerfile` (`node:24.13.0-slim`).
- Next.js 16 Proxy: use `src/proxy.ts` (never `middleware.ts`) only for lightweight optimistic cookie redirects; never query DB in Proxy.
- Cache Components (`cacheComponents: true`): every Server Component reading `cookies()` or `headers()` MUST sit inside `<Suspense>` and NEVER be awaited at top level of a layout.
- Build-time env safety: `src/config/env.ts` and `src/db/index.ts` MUST NOT throw at import time or when `NEXT_PHASE === "phase-production-build"` / `SKIP_ENV_VALIDATION=1` so `pnpm build` and `docker build` pass without runtime secrets.
- `src/server/` MUST have zero `next/*` or `better-auth/next-js` imports; only `src/server/modules/auth/` may import `better-auth`.
- All 4 modes (`full`, `no-rbac`, `no-tenant`, `core-only`) MUST pass `pnpm typecheck`, `pnpm lint`, and `pnpm build`.
- Strip markers MUST NEVER be nested; `src/server/app.ts` chains optional `.route(...)` calls before terminal Core `.route("/health", healthRoutes);`.
- Single immutable workspace `owner` in v1 (no ownership transfer/multi-owner); unified Role Assignments live as Tab 2 inside `/settings/roles` in Mode 1 and Mode 3.

## Review Focus

1. **Malformed or nested `@strip` markers corrupting stripped files** — unbalanced/nested markers must throw with file path + line number before writing (Task 2 `tests/scripts/strip-engine.test.ts`).
2. **Next.js import leaking into `src/server/`** — breaks standalone Hono liftability; caught by static import scan (Task 4 `tests/server/auth-and-health.test.ts`).
3. **RBAC privilege escalation by non-owner role managers** — actor with `role:manage` lacking `tenant:delete` trying to grant `tenant:delete` or edit `owner` roles must get `403` (Task 5 `tests/server/rbac.test.ts`).
4. **Runtime `RBAC_ENABLED=false` leaving Mode 1 tenant mutations open** — must enforce `fallbackTenantRoles` (`["owner"]`) on tenant mutations and return `403 RBAC_DISABLED` on `/api/rbac/*` (Task 5 `tests/server/rbac.test.ts`).
5. **Invitation abuse & open-redirect `callbackUrl`** — reject expired (`410`), accepted (`409`), or email-mismatched (`403`) tokens, and block external/`//` `callbackUrl` redirects (Task 6 `tests/server/tenant.test.ts`, Task 7 `tests/features/auth-ui.test.ts`).

---

### Task 1: Dependencies, Tooling, Env Config & Shared Contracts

**Files:** Modify `package.json`, `pnpm-workspace.yaml`, `.gitignore`; Create `docker-compose.yml`, `.env.example`, `drizzle.config.ts`, `vitest.config.ts`, `components.json`, `src/config/{env,auth.config,features}.ts`, `src/shared/types/auth.ts`, `src/shared/permissions.ts`, `src/shared/schemas/{auth,tenant,rbac}.schema.ts`; Test `tests/config/env-auth-permissions.test.ts`.
**Interfaces (Produces):** `parseEnv(raw)`, `getEnv()`, `getAuthProvidersConfig(env?)`, `getFeatures()` (`{ rbacEnabled }`), `AuthUser`, `AuthSession`, `PERMISSIONS`, `Permission`, `ALL_PERMISSIONS`, `PERMISSION_GROUPS`, `isValidPermission()`, Zod schemas (`updateProfileSchema`, `createTenantSchema`, `updateTenantSchema`, `setActiveTenantSchema`, `createInvitationSchema`, `updateMemberRoleSchema`, `createRoleSchema`, `updateRoleSchema`, `assignUserRolesSchema`).

- [ ] **Step 1:** Install deps (`hono`, `@hono/zod-validator`, `zod`, `better-auth`, `drizzle-orm`, `pg`, `@tanstack/react-query`, `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`, `sonner`, `@radix-ui/react-{avatar,checkbox,dialog,dropdown-menu,label,select,separator,slot,tabs}`) and devDeps (`drizzle-kit`, `@types/pg`, `vitest`, `tsx`, `dotenv`, `tw-animate-css`). Allow `esbuild: true` in `pnpm-workspace.yaml` if needed. Add scripts (`test`, `test:watch`, `db:generate`, `db:push`, `db:studio`, `db:seed`, `setup`, `strip:tenant`, `strip:rbac`, `verify:strip`) and create `docker-compose.yml` (Postgres 17), `.env.example`, `drizzle.config.ts`, `vitest.config.ts`, `components.json` (`tailwind.config: ""` for Tailwind v4).
- [ ] **Step 2:** Write failing tests in `tests/config/env-auth-permissions.test.ts` asserting: build-phase `parseEnv` allows missing `DATABASE_URL`/`BETTER_AUTH_SECRET`; runtime throws if missing; `RBAC_ENABLED` parses `"false"`->`false`, unset->`true`; `getAuthProvidersConfig` registers Google/GitHub only when BOTH clientId & clientSecret are set; `ALL_PERMISSIONS` has exact 9 active keys (`role:read`, `role:manage`, `user:read`, `user_role:assign`, `tenant:update`, `tenant:delete`, `member:read`, `member:invite`, `member:remove`) and `isValidPermission("settings:manage") === false`.
- [ ] **Step 3:** Run `pnpm test tests/config/env-auth-permissions.test.ts` -> expect FAIL.
- [ ] **Step 4:** Implement `src/config/{env,auth.config,features}.ts`, `src/shared/types/auth.ts`, `src/shared/permissions.ts` (tenant perms wrapped in `@strip:tenant`), and `src/shared/schemas/{auth,tenant,rbac}.schema.ts` (`createInvitationSchema` uses `@strip:rbac` `rbacRoleId` / `@strip:rbac:fallback` `memberRole`).
- [ ] **Step 5:** Run `pnpm test tests/config/env-auth-permissions.test.ts && pnpm typecheck` -> expect PASS.
- [ ] **Step 6:** Commit (`feat: add core dependencies, tooling, env config, and shared contracts`).

---

### Task 2: Deterministic Strip Engine & 10-Minute Setup Scripts (`scripts/`)

**Files:** Create `scripts/lib/{strip-engine,strip-manifest}.ts`, `scripts/{strip-tenant,strip-rbac,setup,verify-strip}.ts`; Test `tests/scripts/strip-engine.test.ts`.
**Interfaces (Produces):** `StripModule = "tenant" | "rbac"`, `processMarkers(content, moduleName, filePath?)`, `validateMarkers(content, filePath?)`, `stripModuleInDir(rootDir, moduleName, opts?)`, `updatePackageJsonName(rootDir, name)`, `STRIP_MANIFESTS`.

- [ ] **Step 1:** Write failing tests in `tests/scripts/strip-engine.test.ts`: TS block removal leaves other module markers intact; `// @strip:<mod>:fallback` uncomments fallback lines preserving indentation; JSX `{/* @strip:<mod>:start */}` removal & fallback; throws with `filePath` + line number on unclosed or nested markers (**Review Focus #1**); end-to-end temp-dir strip deletes manifest paths, removes scripts from `package.json`, and deletes `scripts/` when no strip scripts remain.
- [ ] **Step 2:** Run `pnpm test tests/scripts/strip-engine.test.ts` -> expect FAIL.
- [ ] **Step 3:** Implement `strip-engine.ts` (strict non-nesting line state machine for TS/JS & JSX markers, directory walker skipping `node_modules`/`.git`/`.next`/`drizzle`/`docs`, `package.json` cleaner), `strip-manifest.ts` (exact file/dir/test/script lists for `tenant` and `rbac`), `strip-tenant.ts`, `strip-rbac.ts`, `setup.ts` (interactive `readline/promises` + `--name`, `--no-tenant`, `--no-rbac`, `--keep-scripts`), and `verify-strip.ts` (copies repo to temp dirs with symlinked `node_modules` for all 4 modes, runs `setup.ts`, checks marker absence + `typecheck` + `lint` + optional `--build`).
- [ ] **Step 4:** Run `pnpm test tests/scripts/strip-engine.test.ts && pnpm typecheck` -> expect PASS.
- [ ] **Step 5:** Commit (`feat: add deterministic strip engine and setup scripts`).

---

### Task 3: Database Schema, Lazy Connection & Seed (`src/db/`)

**Files:** Create `src/db/schema/{auth,tenant,rbac,index}.ts`, `src/db/{index,seed}.ts`; Test `tests/db/schema-and-strip.test.ts`.
**Interfaces (Produces):** `users`, `sessions`, `accounts`, `verifications` (+ relations); `tenants`, `tenantMembers`, `tenantInvitations`, `TenantMemberRole`; `roles`, `rolePermissions`, `userRoles`; `schema` barrel; lazy `getDb()`, `getPool()`, `db` proxy.

- [ ] **Step 1:** Write failing tests in `tests/db/schema-and-strip.test.ts`: importing `@/db` without `DATABASE_URL` in build phase does not throw; all schema files pass `validateMarkers`; stripping `tenant` from `rbac.schema.ts` removes `tenantId` and activates global `roles_slug_uidx` + PK `(userId, roleId)`; stripping `rbac` from `tenant.schema.ts` widens `TenantMemberRole` to `"owner" | "admin" | "member"` and swaps `rbacRoleId` to `memberRole`.
- [ ] **Step 2:** Run `pnpm test tests/db/schema-and-strip.test.ts` -> expect FAIL.
- [ ] **Step 3:** Implement `auth.schema.ts` (Better Auth plural PG schema + relations), `tenant.schema.ts`, `rbac.schema.ts`, `schema/index.ts`, lazy `src/db/index.ts`, and idempotent `src/db/seed.ts`.
- [ ] **Step 4:** Run `pnpm test tests/db/schema-and-strip.test.ts && pnpm typecheck` -> expect PASS.
- [ ] **Step 5:** Commit (`feat: add modular Drizzle schema, lazy db connection, and seed script`).

---

### Task 4: Core Hono Server, Error Envelope, Auth Module & Next.js 16 Proxy

**Files:** Create `src/server/{errors,types,app}.ts`, `src/server/middleware/auth.middleware.ts`, `src/server/modules/health/health.routes.ts`, `src/server/modules/auth/{auth,auth.adapter,auth.routes}.ts`, `src/app/api/[[...route]]/route.ts`, `src/proxy.ts`; Test `tests/server/auth-and-health.test.ts`.
**Interfaces (Consumes):** `getEnv`, `getAuthProvidersConfig`, `AuthUser`, `AuthSession`, `updateProfileSchema`, `getDb`, auth tables.
**Interfaces (Produces):** `AppError`, `handleAppError`, `zodErrorHook`, `AppEnv`, `AuthAdapter`, `authAdapter.getSessionFromHeaders(headers)`, `createAuthMiddleware(adapter?)`, `sessionMiddleware`, `requireAuth()`, `app`, `AppType`.

- [ ] **Step 1:** Write failing tests in `tests/server/auth-and-health.test.ts`: `GET /api/health` -> `200 { status: "ok" }`; `GET /api/auth-config/providers` exposes active OAuth only (no secrets); `requireAuth()` returns `401 UNAUTHORIZED` when unauthenticated and injects neutral `AuthUser` when authenticated; `zodErrorHook` returns `400 VALIDATION_ERROR`; static scan of `src/server/**/*.ts` finds zero `next/*` or `better-auth/next-js` imports, and zero `better-auth` imports outside `src/server/modules/auth/` (**Review Focus #2**).
- [ ] **Step 2:** Run `pnpm test tests/server/auth-and-health.test.ts` -> expect FAIL.
- [ ] **Step 3:** Implement `errors.ts`, `types.ts`, `auth.ts` (lazy `betterAuth` with `drizzleAdapter(getDb(), { provider: "pg", schema: { users, sessions, accounts, verifications }, usePlural: true })`, NO `nextCookies()`, env-driven `socialProviders`, Mode 3 `@strip:tenant:fallback` `databaseHooks.user.create.after` hook slot), `auth.adapter.ts`, `auth.middleware.ts`, `auth.routes.ts` (`/auth/*`, `/auth-config/providers`, `/me`, `PATCH /me/profile`), `health.routes.ts`, `app.ts` (chained `.route(...)` ending with `.route("/health", healthRoutes);`), `src/app/api/[[...route]]/route.ts` (`handle(app)` from `hono/vercel`), and `src/proxy.ts` (`getSessionCookie` from `better-auth/cookies` redirecting `/dashboard/:path*` and `/settings/:path*`).
- [ ] **Step 4:** Run `pnpm test tests/server/auth-and-health.test.ts && pnpm typecheck` -> expect PASS.
- [ ] **Step 5:** Commit (`feat: add core Hono server, Better Auth adapter, and Next.js 16 proxy`).

---

### Task 5: Hybrid RBAC Backend Module & Middleware (`@strip:rbac`)

**Files:** Create `src/server/middleware/rbac.middleware.ts`, `src/server/modules/rbac/{rbac.repository,rbac.service,rbac.routes}.ts`; Modify `src/server/modules/auth/{auth,auth.routes}.ts`, `src/server/app.ts`, `src/db/seed.ts`; Test `tests/server/rbac.test.ts`.
**Interfaces (Consumes):** `PERMISSIONS`, `Permission`, RBAC Zod schemas, `getFeatures`, `roles`, `rolePermissions`, `userRoles`, `users`, `requireAuth`, `AppError`.
**Interfaces (Produces):** `requireRbacEnabled()`, `requirePermission(permission, { fallbackTenantRoles?, tenantScoped? })`, `rbacService` (`getUserPermissions`, `getUserRoles`, `listRoles`, `createRole`, `updateRole`, `deleteRole`, `listAssignments`, `setUserRoles`, `seedDefaultTenantRoles`, `ensureGlobalSystemRoles`, `bootstrapGlobalUser`), `rbacRoutes` (`/api/rbac/roles`, `/api/rbac/roles/:roleId`, `/api/rbac/assignments`, `/api/rbac/assignments/:userId`).

- [ ] **Step 1:** Write failing tests in `tests/server/rbac.test.ts`: `requirePermission` allows tenant `owner`, allows holder of DB permission, rejects missing permission (`403`); when `rbacEnabled=false`, tenant mutation (`fallbackTenantRoles: ["owner"]`) rejects `member` (`403`) and allows `owner`, global route passes through, and `/api/rbac/roles` returns `403 RBAC_DISABLED` (**Review Focus #4**); non-owner with `role:manage` lacking `tenant:delete` receives `403 PRIVILEGE_ESCALATION` when granting `tenant:delete` or modifying owner roles (**Review Focus #3**); deleting `isSystem: true` role returns `400 SYSTEM_ROLE_IMMUTABLE`; Mode 3 `bootstrapGlobalUser` assigns `Admin` to first user and `Member` to second.
- [ ] **Step 2:** Run `pnpm test tests/server/rbac.test.ts` -> expect FAIL.
- [ ] **Step 3:** Implement `rbac.repository.ts` (`listTenantMemberAssignments` under `@strip:tenant` + `listGlobalUserAssignments` under `@strip:tenant:fallback`), `rbac.service.ts` (Mode 1 tenant seed: `Admin` = all perms except `tenant:delete`, `Member` = read perms; Mode 3 global seed & first-user bootstrap; privilege-escalation & system-role guards), `rbac.middleware.ts`, `rbac.routes.ts`. Mount `/rbac` in `app.ts`, enrich `/api/me`, wire `auth.ts` Mode 3 hook & `seed.ts`.
- [ ] **Step 4:** Run `pnpm test tests/server/rbac.test.ts && pnpm typecheck` -> expect PASS.
- [ ] **Step 5:** Commit (`feat: add Hybrid RBAC service, middleware, routes, and privilege guards`).

---

### Task 6: Multi-Tenant Backend Module & Middleware (`@strip:tenant`)

**Files:** Create `src/server/middleware/tenant.middleware.ts`, `src/server/modules/tenant/{tenant.repository,tenant.service,tenant.routes}.ts`; Modify `src/server/{types,app}.ts`, `src/server/modules/auth/auth.routes.ts`, `src/server/modules/rbac/rbac.routes.ts`; Test `tests/server/tenant.test.ts`.
**Interfaces (Consumes):** Tenant tables & Zod schemas, `requireAuth`, `requirePermission` (`@strip:rbac`), `rbacService.seedDefaultTenantRoles` (`@strip:rbac`), `AppError`.
**Interfaces (Produces):** `ACTIVE_TENANT_COOKIE = "active_tenant_id"`, `requireTenant()`, `requireTenantRole(...roles)`, `tenantRoutes` mounted at `/api/tenants` (`GET/POST /`, `POST /active`, `PATCH/DELETE /current`, `GET/DELETE /current/members`, `@strip:rbac:fallback` `PATCH /current/members/:userId/role`, `GET/POST/DELETE /current/invitations`, `GET/POST /invitations/:token(/accept)`).

- [ ] **Step 1:** Write failing tests in `tests/server/tenant.test.ts`: `requireTenant()` prefers `X-Tenant-Id` over `active_tenant_id` cookie, rejects missing (`400 TENANT_REQUIRED`) and non-member (`403 NOT_TENANT_MEMBER`); `requireTenantRole("owner")` rejects non-owner (`403`); `removeMember` refuses removing `owner` (`403 CANNOT_REMOVE_OWNER`); `acceptInvitation` rejects expired (`410 INVITATION_EXPIRED`), accepted (`409 INVITATION_ALREADY_ACCEPTED`), and email-mismatched (`403 INVITATION_EMAIL_MISMATCH`) tokens while accepting case-insensitive email match (**Review Focus #5**); `createTenant` adds creator as `owner` and calls `seedDefaultTenantRoles`.
- [ ] **Step 2:** Run `pnpm test tests/server/tenant.test.ts` -> expect FAIL.
- [ ] **Step 3:** Implement `tenant.middleware.ts`, `tenant.repository.ts`, `tenant.service.ts` (32-byte hex invite tokens, 7-day expiry, documented optional `onInvitationCreated` hook), `tenant.routes.ts` (`httpOnly` `active_tenant_id` cookie, `@strip:rbac` `requirePermission` + `@strip:rbac:fallback` `requireTenantRole`). Wire `types.ts`, `app.ts`, `/api/me`, and `rbac.routes.ts` (`requireTenant()`).
- [ ] **Step 4:** Run `pnpm test tests/server/tenant.test.ts && pnpm typecheck` -> expect PASS.
- [ ] **Step 5:** Commit (`feat: add Multi-Tenant middleware, workspace management, and invitations API`).

---

### Task 7: UI Foundation, shadcn/ui Primitives, Hono RPC Client & Auth UI

**Files:** Modify `src/app/{globals.css,layout.tsx,page.tsx}`; Create `src/lib/{utils,api-client,query-client}.ts`, `src/components/ui/{button,input,label,card,badge,checkbox,dialog,dropdown-menu,select,separator,skeleton,table,tabs,avatar,sonner}.tsx`, `src/features/auth/{auth-client,safe-redirect,hooks,server}.ts`, `src/features/auth/components/{OAuthButtons,LoginForm,RegisterForm,UserMenu,ProfileForm}.tsx`, `src/app/(auth)/{layout,login/page,register/page}.tsx`; Test `tests/features/auth-ui.test.ts`.
**Interfaces (Produces):** `cn()`, `apiClient` (`hc<AppType>("/")`), `ApiClientError`, `unwrapApiResponse()`, `QueryProvider` (`environmentManager.isServer()`), `sanitizeCallbackUrl()`, `authClient`, `ME_QUERY_KEY`, `useMe()`, `useAuthProviders()`, `useUpdateProfile()`, `getServerSession()`.

- [ ] **Step 1:** Write failing tests in `tests/features/auth-ui.test.ts`: `sanitizeCallbackUrl` allows `/invite/abc` and `/settings/roles?tab=assignments`, rejects `https://evil.com`, `//evil.com`, `javascript:alert(1)` back to `"/dashboard"` (**Review Focus #5**); `unwrapApiResponse` throws `ApiClientError` with parsed `status` & `code`.
- [ ] **Step 2:** Run `pnpm test tests/features/auth-ui.test.ts` -> expect FAIL.
- [ ] **Step 3:** Configure Tailwind v4 shadcn CSS variables in `globals.css`, implement `src/lib/*`, accessible shadcn/ui components in `src/components/ui/`, Auth client/hooks/server DAL/forms (`OAuthButtons` renders only active providers from `/api/auth-config/providers`), root `layout.tsx`, landing `page.tsx`, and `(auth)/{login,register}` pages with `<Suspense>` around `useSearchParams()`.
- [ ] **Step 4:** Run `pnpm test tests/features/auth-ui.test.ts && pnpm typecheck` -> expect PASS.
- [ ] **Step 5:** Commit (`feat: add shadcn/ui foundation, Hono RPC client, TanStack Query, and Auth UI`).

---

### Task 8: Dashboard Shell, Tenant UI & Invite Acceptance Flow (`@strip:tenant`)

**Files:** Create `src/features/tenant/hooks.ts`, `src/features/tenant/components/{TenantSwitcher,CreateTenantDialog,WorkspaceOnboardingCard,MembersManager,InviteMemberDialog,WorkspaceSettingsCard,AcceptInviteView}.tsx`, `src/app/(dashboard)/{layout,dashboard/page,settings/layout,settings/page,settings/members/page}.tsx`, `src/app/invite/[token]/page.tsx`.
**Interfaces (Consumes):** `apiClient`, `unwrapApiResponse`, `useMe`, `ME_QUERY_KEY`, `getServerSession`, `ProfileForm`, `UserMenu`, shadcn/ui primitives.
**Interfaces (Produces):** Tenant TanStack Query hooks (`useCreateTenant`, `useSwitchTenant`, `useUpdateTenant`, `useDeleteTenant`, `useTenantMembers`, `useRemoveMember`, `useTenantInvitations`, `useCreateInvitation`, `useRevokeInvitation`, `useInvitationPreview`, `useAcceptInvitation`, `@strip:rbac:fallback` `useUpdateMemberRole`), Dashboard & Settings layouts with clean JSX `@strip:tenant` and `@strip:rbac` markers and `<Suspense>` around dynamic session reads.

- [ ] **Step 1:** Implement `src/features/tenant/hooks.ts` and components (`TenantSwitcher`, `CreateTenantDialog`, `WorkspaceOnboardingCard` for 0-tenant onboarding, `MembersManager`, `InviteMemberDialog` with copyable `/invite/<token>` link and `@strip:rbac` role select / Mode 2 fallback, `WorkspaceSettingsCard`, `AcceptInviteView`).
- [ ] **Step 2:** Implement `src/app/(dashboard)/layout.tsx` (static chrome + `<Suspense>` wrapping dynamic `<DashboardAuthGate>` & `<UserMenu />` / `@strip:tenant` `<TenantSwitcher />` — zero top-level `await` for `cacheComponents: true`), `dashboard/page.tsx`, `settings/layout.tsx` (`Profile`, `@strip:tenant` `Members`, `@strip:rbac` `Roles`), `settings/page.tsx` (`<ProfileForm />`), `settings/members/page.tsx`, and `invite/[token]/page.tsx` (awaits `params` inside `<Suspense>`).
- [ ] **Step 3:** Run `pnpm typecheck && pnpm lint` -> expect PASS.
- [ ] **Step 4:** Commit (`feat: add dashboard shell, tenant switcher, members management, and invite flow`).

---

### Task 9: Hybrid RBAC UI & `<Can />` Guard (`@strip:rbac`)

**Files:** Create `src/features/rbac/{can-access,hooks}.ts`, `src/features/rbac/components/{Can,RolesManager,RoleFormDialog,AssignmentsTab}.tsx`, `src/app/(dashboard)/settings/roles/page.tsx`; Modify `src/features/tenant/components/{MembersManager,WorkspaceSettingsCard}.tsx`, `src/app/(dashboard)/settings/layout.tsx`; Test `tests/features/rbac-guard.test.ts`.
**Interfaces (Produces):** `canAccess({ rbacEnabled, permissions, required, isOwner? })`, `<Can permission fallback>`, RBAC hooks (`usePermissions`, `useRoles`, `useCreateRole`, `useUpdateRole`, `useDeleteRole`, `useRoleAssignments`, `useAssignUserRoles`).

- [ ] **Step 1:** Write failing tests in `tests/features/rbac-guard.test.ts` testing `canAccess` across `rbacEnabled=false` (`true`), `isOwner=true` (`true`), matching permission (`true`), and missing permission (`false`).
- [ ] **Step 2:** Run `pnpm test tests/features/rbac-guard.test.ts` -> expect FAIL.
- [ ] **Step 3:** Implement `can-access.ts`, `hooks.ts`, `Can.tsx`, `RoleFormDialog.tsx` (grouped checkboxes from `PERMISSION_GROUPS`, disables permissions non-owner lacks), `AssignmentsTab.tsx` (works in Mode 1 & Mode 3), `RolesManager.tsx` (Tab 1: Roles & Permissions, Tab 2: Role Assignments), and `settings/roles/page.tsx` (disabled notice when `!rbacEnabled`). Wire `<Can>` in `MembersManager` & `WorkspaceSettingsCard` with `@strip:rbac:fallback` Mode 2 role gating, and hide Roles link in `settings/layout.tsx` when `!rbacEnabled`.
- [ ] **Step 4:** Run `pnpm test tests/features/rbac-guard.test.ts && pnpm typecheck && pnpm lint` -> expect PASS.
- [ ] **Step 5:** Commit (`feat: add Hybrid RBAC UI, Role Assignments tab, and <Can /> guard`).

---

### Task 10: 4-Mode Strip Matrix Verification, Full Build & Documentation

**Files:** Modify `README.md` (and fix any strip/build seam uncovered by `verify:strip`).

- [ ] **Step 1:** Rewrite `README.md` for `next-hono-starter` (Single Repo + Feature-First + Strip Script architecture, 10-minute quick start, 4 modes table, `pnpm setup`/`strip:*`, env-driven OAuth, `RBAC_ENABLED`, lifting `src/server/` standalone, swapping Auth/ORM, Docker deployment).
- [ ] **Step 2:** Run Mode 1 full verification: `pnpm test && pnpm typecheck && pnpm lint && pnpm format:check && pnpm build` -> expect all PASS (zero DB/Auth runtime secrets required for `pnpm build`).
- [ ] **Step 3:** Run 4-mode strip verification with builds: `pnpm verify:strip --build` -> expect `full`, `no-rbac`, `no-tenant`, and `core-only` ALL pass marker check + `typecheck` + `lint` + `build` in isolated temp copies while leaving repo clean. Fix any issue found and re-run Steps 2–3.
- [ ] **Step 4:** Commit (`docs: update README for next-hono-starter 4-mode setup and architecture`).
