# next-hono-starter

A single-repository, feature-first full-stack boilerplate built on **Next.js 16**, **Hono v4**, **PostgreSQL 17 + Drizzle ORM**, **Better Auth**, **TanStack Query**, and **shadcn/ui** on **Tailwind CSS v4**.

`main` ships complete with **Multi-Tenancy** and **Hybrid RBAC**. Within the first 10 minutes after cloning for a new project, run `pnpm run setup` (or `pnpm strip:tenant` / `pnpm strip:rbac`) to keep both modules or cleanly strip what you do not need into one of four verified, type-safe output modes.

## Tech Stack

- **Framework:** Next.js 16 (`output: "standalone"`, `cacheComponents: true`, `partialPrefetching: true`, `reactCompiler: true`, Turbopack)
- **API & RPC:** Hono v4 + Hono RPC (`hc<AppType>`) + `@hono/zod-validator`
- **Database & ORM:** PostgreSQL 17 (`docker-compose.yml`) + Drizzle ORM (`drizzle-orm`, `pg`, `drizzle-kit`)
- **Auth:** Better Auth (`better-auth`) behind a neutral `AuthAdapter` boundary (Email/Password + env-driven Google & GitHub OAuth)
- **Client State & Validation:** TanStack Query v5 + Zod v4
- **UI:** React 19, Tailwind CSS v4, shadcn/ui primitives (`src/components/ui/`), Sonner toasts
- **Tooling & Testing:** TypeScript (`strict: true`), Vitest, ESLint 9 (flat config), Prettier (`prettier-plugin-tailwindcss`), Husky, `pnpm@12.23.0`

## Architecture Overview

- **Single Repo + Feature-First + Strip Script:** Rather than maintaining drifting branches or separate template repos, `main` is the single source of truth. Optional modules (`tenant` and `rbac`) are isolated behind deterministic `// @strip:<module>:start|fallback|end` and `{/* @strip:<module>:start|fallback|end */}` markers processed by `scripts/lib/strip-engine.ts`.
- **Clean Hono Boundary (`src/server/`):** The Hono API uses Web Standard `Request`/`Response` with zero Next.js runtime imports. Next.js mounts it at `/api` via `src/app/api/[[...route]]/route.ts` (`hono/vercel` `handle(app)`), so it deploys in one container today and can be lifted to a standalone server later without rewriting routes or services.
- **Swappable Auth & ORM Boundaries:** Non-auth modules depend only on neutral `AuthUser` / `AuthSession` contracts (`src/shared/types/auth.ts`) and `authAdapter` (`src/server/modules/auth/auth.adapter.ts`). Database queries live inside per-module repositories (`src/server/modules/*/*.repository.ts`) rather than route handlers or UI components.
- **Next.js 16 Proxy & Suspense Boundaries:** `src/proxy.ts` performs lightweight optimistic session-cookie redirects for `/dashboard/*` and `/settings/*`. Authoritative auth, tenant membership, and RBAC checks run in Hono middleware and Server Components behind `<Suspense>` boundaries (`cacheComponents: true`).
- **Build-Safe Env & Lazy DB/Auth Init:** `src/config/env.ts`, `src/db/index.ts`, and `src/server/modules/auth/auth.ts` validate runtime secrets lazily and skip strict secret checks during `NEXT_PHASE === "phase-production-build"` or `SKIP_ENV_VALIDATION=1`, allowing `pnpm build` and `docker build` to succeed without runtime secrets.

## 4 Output Modes

| Mode                     | Configuration              | How to Produce                                                                    | Included Modules                                                         |
| ------------------------ | -------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Mode 1 (`full`)**      | Multi-Tenant + Hybrid RBAC | Default `main` (or `pnpm run setup`)                                              | Core Auth + Tenants + Invitations + Hybrid RBAC                          |
| **Mode 2 (`no-rbac`)**   | Multi-Tenant Simple        | `pnpm run setup -- --no-rbac` or `pnpm strip:rbac`                                | Core Auth + Tenants + Invitations (`owner` / `admin` / `member` roles)   |
| **Mode 3 (`no-tenant`)** | Global + Hybrid RBAC       | `pnpm run setup -- --no-tenant` or `pnpm strip:tenant`                            | Core Auth + Global Hybrid RBAC (first user auto-bootstrapped as `Admin`) |
| **Mode 4 (`core-only`)** | Minimal Core               | `pnpm run setup -- --no-tenant --no-rbac` (or both `strip:tenant` + `strip:rbac`) | Next.js 16 + Hono + Multi-Provider Auth + Profile Settings               |

> **Important (`pnpm run setup` vs `pnpm setup`):** Always invoke the setup wizard with **`pnpm run setup`** (and pass flags after `--`, e.g., `pnpm run setup -- --no-tenant`). Bare `pnpm setup` triggers pnpm's own built-in shell setup command.

### Setup & Strip CLI Options

- **Interactive / Flag-Driven Setup (`scripts/setup.ts`):**
  ```bash
  pnpm run setup
  pnpm run setup -- --name my-app --no-tenant --no-rbac
  ```
  Supported flags: `--name <pkg>`, `--no-tenant`, `--tenant`, `--no-rbac`, `--rbac`, `--keep-scripts`, `--yes` / `-y`, `--help` / `-h`. By default, `pnpm run setup` updates `"name"` in `package.json` when prompted interactively or when `--name` is provided in non-interactive mode, strips unselected modules, removes setup/strip scripts from `package.json`, and deletes `scripts/`, `tests/scripts`, and `tests/db/schema-and-strip.test.ts` (pass `--keep-scripts` to retain them).
- **Targeted Strip Commands:**
  - `pnpm strip:tenant [--keep-scripts] [--dry-run]`
  - `pnpm strip:rbac [--keep-scripts] [--dry-run]`
- **Maintainer Verification Matrix:**
  - `pnpm verify:strip` — Copies the workspace into isolated temp directories and runs marker checks, `next typegen`, `typecheck`, `lint`, and `test` across `full`, `no-rbac`, `no-tenant`, and `core-only`.
  - `pnpm verify:strip --build` — Also materializes `node_modules` and runs `pnpm build` in all 4 modes.

## Prerequisites

- **Node.js** 20+ (Docker uses `24.13.0-slim`)
- **pnpm** (`corepack enable pnpm` uses `pnpm@12.23.0` from `package.json`)
- **Docker** (for local PostgreSQL 17 via `docker-compose.yml`)

## Using This Template

### Option 1: Using `create-next-app` (Recommended)

Bootstrap a new project directly from this repository using the Next.js CLI (automatically skips the template's git history, initializes a fresh repo, and installs dependencies):

```bash
pnpm create next-app --example "https://github.com/Moscart/next-hono-starter" my-app
cd my-app
pnpm run setup
```

### Option 2: GitHub "Use this template"

1. Go to [Moscart/next-hono-starter](https://github.com/Moscart/next-hono-starter) and click **Use this template** -> **Create a new repository**.
2. Clone your newly created repository, install dependencies, and run setup:

```bash
git clone https://github.com/<your-username>/<your-new-repo>.git
cd <your-new-repo>
pnpm install
pnpm run setup
```

### Option 3: Shallow `git clone`

```bash
git clone --depth=1 https://github.com/Moscart/next-hono-starter.git my-app
cd my-app
rm -rf .git && git init
pnpm install
pnpm run setup
```

> `pnpm run setup` updates `"name"` in `package.json` and strips any modules you don't need before your first commit. Running `pnpm install` after `git init` automatically sets up the Husky git hooks via `"prepare": "husky"`.

## 10-Minute Quick Start

Once you have created or cloned the repository locally:

```bash
# 1. Install dependencies (skip if already installed via create-next-app)
pnpm install

# 2. Choose your project mode & package name (optional: pass -- --no-tenant / --no-rbac)
pnpm run setup

# 3. Create environment file and set a real BETTER_AUTH_SECRET (e.g. openssl rand -base64 32)
cp .env.example .env

# 4. Start local PostgreSQL 17
docker compose up -d

# 5. Push Drizzle schema and seed baseline data
pnpm db:push
pnpm db:seed

# 6. Start the development server
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Environment, OAuth & Hybrid RBAC

All environment variables are documented in `.env.example` and validated by `src/config/env.ts`.

### Env-Driven Multi-Provider Auth

- **Email & Password** is enabled out of the box (email verification is disabled by default; `src/server/modules/auth/auth.ts` marks the `emailVerification.sendVerificationEmail` hook point if you add SMTP/Resend later).
- **Google & GitHub OAuth** (`src/config/auth.config.ts`) register automatically only when **both** credentials for a provider are non-empty in `.env`:
  - `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`
  - `GITHUB_CLIENT_ID` & `GITHUB_CLIENT_SECRET`
- `GET /api/auth-config/providers` returns the active non-secret provider list (`{ emailPassword: true, oauth: [...] }`) so `/login` and `/register` render only configured OAuth buttons.

### Hybrid RBAC & `RBAC_ENABLED` Runtime Toggle

- **Runtime Toggle (`src/config/features.ts`):** `RBAC_ENABLED` defaults to `true`. Set `RBAC_ENABLED="false"` in `.env` to disable RBAC enforcement without removing the module:
  - `/api/rbac/*` endpoints return `403` (`RBAC_DISABLED`).
  - The Settings sidebar hides the **Roles** link (visiting `/settings/roles` shows a disabled notice).
  - Tenant-scoped routes in `requirePermission()` fall back to `fallbackTenantRoles` (default `["owner"]` for destructive actions), and `<Can />` permits UI actions gated only by RBAC.
- **Permissions Catalog (`src/shared/permissions.ts`):**
  - Always present with RBAC: `role:read`, `role:manage`, `user:read`, `user_role:assign`.
  - Present when Multi-Tenancy is enabled (`@strip:tenant`): `tenant:update`, `tenant:delete`, `member:read`, `member:invite`, `member:remove`.
- **Privilege-Escalation Guard:** Non-owner users creating or updating custom roles cannot grant permissions they do not hold themselves, and workspace owners are protected from removal or role modification.

## Swapping Boundaries & Standalone Hono

### Lifting `src/server/` to a Standalone Hono Server

`src/server/app.ts` exports `app` (`basePath("/api")`) and `AppType` with zero Next.js imports. To run the API as a standalone service (for example on Node via `@hono/node-server` or Bun):

1. Create a standalone entrypoint importing `{ app }` from `./src/server/app` and serve it on your chosen runtime/port.
2. Add CORS middleware on `app` (`credentials: true`, allowing your `NEXT_PUBLIC_APP_URL` origin) if the Next.js frontend and standalone API live on different origins. Keep `NEXT_PUBLIC_APP_URL` for the Next.js frontend, introduce a separate `NEXT_PUBLIC_API_URL` for the standalone API, point `src/lib/api-client.ts` (`hc<AppType>`) and `src/features/auth/auth-client.ts` (`baseURL`) at `NEXT_PUBLIC_API_URL`, and configure Better Auth in `src/server/modules/auth/auth.ts` with `BETTER_AUTH_URL` (the standalone API origin) and `trustedOrigins: [env.NEXT_PUBLIC_APP_URL]`.
3. Remove `src/app/api/[[...route]]/route.ts` once client requests route directly to the standalone server. Note that Server Component session lookups via `getServerSession()` (`src/features/auth/server.ts`) currently import `@/server/modules/auth/auth.adapter` directly on the Next.js server; adapt `getServerSession()` to forward incoming request cookies to the standalone API if the Next.js server should not access the database directly.

### Swapping Auth or ORM

- **Auth (`src/server/modules/auth/` & `src/shared/types/auth.ts`):** Keep `AuthUser`, `AuthSession`, and `authAdapter.getSessionFromHeaders(headers)` intact in `auth.adapter.ts`, swap Better Auth inside `src/server/modules/auth/auth.ts` and `auth.routes.ts`, and update `src/features/auth/auth-client.ts`. All middleware (`auth.middleware.ts`), services, and UI hooks continue working unchanged.
- **ORM / Database (`src/db/` & `src/server/modules/*/*.repository.ts`):** Schema definitions live in `src/db/schema/` and queries are encapsulated inside `tenant.repository.ts`, `rbac.repository.ts`, and `auth.adapter.ts`, isolating Drizzle ORM from route handlers and React components.

## Project Structure

```text
.
├── .husky/                          # Git hooks (pre-commit: lint-staged, pre-push: pnpm build)
├── scripts/                         # Setup, module stripping, and 4-mode verification scripts
│   ├── lib/
│   ├── setup.ts
│   ├── strip-rbac.ts
│   ├── strip-tenant.ts
│   └── verify-strip.ts
├── src/
│   ├── app/                         # Next.js App Router pages, layouts, and Hono API mount
│   │   ├── api/[[...route]]/route.ts
│   │   ├── (auth)/                  # /login, /register
│   │   ├── (dashboard)/             # /dashboard, /settings, /settings/members, /settings/roles
│   │   └── invite/[token]/page.tsx  # Accept workspace invitation
│   ├── components/ui/               # shadcn/ui primitives
│   ├── config/                      # env.ts, auth.config.ts, features.ts
│   ├── db/                          # Lazy pg Pool + Drizzle db, modular schema/, seed.ts
│   ├── features/                    # Feature-first UI modules (auth/, tenant/, rbac/)
│   ├── lib/                         # Hono RPC api-client.ts, query-client.ts, utils.ts
│   ├── proxy.ts                     # Next.js 16 optimistic session-cookie redirect
│   ├── server/                      # Pure Hono backend (app.ts, errors.ts, middleware/, modules/)
│   └── shared/                      # Neutral types/, permissions.ts, Zod schemas/
├── tests/                           # Vitest unit & integration suites
├── docker-compose.yml               # Local PostgreSQL 17 service
├── Dockerfile                       # Multi-stage standalone production build
└── next.config.ts                   # Next.js 16 config (output: "standalone", cacheComponents)
```

## Available Scripts

| Command             | Description                                                  |
| ------------------- | ------------------------------------------------------------ |
| `pnpm dev`          | Start the Next.js development server                         |
| `pnpm build`        | Build the production Next.js bundle (`output: "standalone"`) |
| `pnpm start`        | Start the production Next.js server                          |
| `pnpm typecheck`    | Run TypeScript type checking (`tsc --noEmit`)                |
| `pnpm lint`         | Run ESLint across the project                                |
| `pnpm format`       | Format files with Prettier                                   |
| `pnpm format:check` | Check formatting without modifying files                     |
| `pnpm test`         | Run Vitest test suite once (`vitest run`)                    |
| `pnpm test:watch`   | Run Vitest in watch mode                                     |
| `pnpm db:generate`  | Generate Drizzle SQL migrations                              |
| `pnpm db:push`      | Push Drizzle schema directly to PostgreSQL                   |
| `pnpm db:studio`    | Open Drizzle Studio                                          |
| `pnpm db:seed`      | Run `src/db/seed.ts` (idempotent baseline seed)              |
| `pnpm run setup`    | Interactive / flag-driven project setup & mode selector      |
| `pnpm strip:tenant` | Strip Multi-Tenancy (`tenant`) module                        |
| `pnpm strip:rbac`   | Strip Hybrid RBAC (`rbac`) module                            |
| `pnpm verify:strip` | Verify all 4 strip modes (`--build` also runs `next build`)  |

## Code Quality & Git Hooks

- **Pre-commit (`.husky/pre-commit`):** Runs `pnpm exec lint-staged` (configured in `.lintstagedrc.mjs`).
- **Pre-push (`.husky/pre-push`):** Runs `pnpm build` to verify production builds before pushing.

## Docker (Standalone Deployment)

`next.config.ts` sets `output: "standalone"` and `Dockerfile` runs a multi-stage `node:24.13.0-slim` build. Because `src/config/env.ts` skips strict runtime secret checks during `NEXT_PHASE === "phase-production-build"`, `docker build` succeeds without embedding `.env` secrets in the image:

```bash
docker build -t next-hono-starter .
docker run -p 3000:3000 --env-file .env next-hono-starter
```
