# next-boilerplate

A Next.js App Router boilerplate configured with TypeScript, Tailwind CSS v4, ESLint, Prettier, Husky, and standalone Docker support.

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack, React Compiler)
- **UI:** React 19 + Tailwind CSS v4
- **Language:** TypeScript (`strict: true`)
- **Package Manager:** pnpm (`pnpm@12.21.0`)
- **Linting & Formatting:** ESLint 9 (flat config) + Prettier (`prettier-plugin-tailwindcss`)
- **Git Hooks:** Husky + `lint-staged`

## Prerequisites

- **Node.js** 20+ (Docker uses `24.13.0-slim`)
- **pnpm** (`corepack enable pnpm` will automatically use `pnpm@12.21.0` from `package.json`)

## Using This Template

### Option 1: Using `create-next-app` (Recommended)

Bootstrap a new project directly from this repository using the Next.js CLI (automatically skips the template's git history, initializes a fresh repo, and installs dependencies):

```bash
pnpm create next-app --example "https://github.com/Moscart/next-boilerplate" my-app
cd my-app
pnpm dev
```

### Option 2: GitHub "Use this template"

1. Go to [Moscart/next-boilerplate](https://github.com/Moscart/next-boilerplate) and click **Use this template** -> **Create a new repository**.
2. Clone your newly created repository and install dependencies:

```bash
git clone https://github.com/<your-username>/<your-new-repo>.git
cd <your-new-repo>
pnpm install
pnpm dev
```

### Option 3: Shallow `git clone`

```bash
git clone --depth=1 https://github.com/Moscart/next-boilerplate.git my-app
cd my-app
rm -rf .git && git init
pnpm install
pnpm dev
```

> After creating a project, update `"name"` in `package.json` as needed. Running `pnpm install` after `git init` automatically sets up the Husky git hooks via `"prepare": "husky"`.

## Getting Started (Local Development)

If you already have the repository locally:

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Project Structure

```text
.
├── .husky/                 # Git hooks (pre-commit, pre-push)
├── .vscode/                # VS Code workspace settings
├── public/                 # Static assets
├── src/
│   └── app/                # Next.js App Router pages, layout, and global styles
├── .dockerignore           # Files excluded from Docker build context
├── .lintstagedrc.mjs       # lint-staged configuration (ESLint, Prettier, tsc)
├── .prettierignore         # Files ignored by Prettier
├── .prettierrc             # Prettier & Tailwind CSS class sorting config
├── Dockerfile              # Multi-stage production Docker build (standalone)
├── eslint.config.mjs       # ESLint 9 flat configuration
├── next.config.ts          # Next.js configuration (standalone, React Compiler)
├── package.json            # Dependencies, scripts, and packageManager
├── pnpm-workspace.yaml     # pnpm build script allowlist
└── tsconfig.json           # TypeScript configuration (@/* path alias)
```

## Available Scripts

| Command             | Description                                   |
| ------------------- | --------------------------------------------- |
| `pnpm dev`          | Start the development server                  |
| `pnpm build`        | Build the application for production          |
| `pnpm start`        | Start the production Next.js server           |
| `pnpm typecheck`    | Run TypeScript type checking (`tsc --noEmit`) |
| `pnpm lint`         | Run ESLint across the project                 |
| `pnpm format`       | Format files with Prettier                    |
| `pnpm format:check` | Check formatting without modifying files      |

## Code Quality & Editor Setup

- **Pre-commit hook:** Runs `lint-staged` (configured in `.lintstagedrc.mjs`: `eslint --fix` + `prettier --write` on JS/TS files, `tsc --noEmit` when TypeScript files are staged, and `prettier --write` on config/style/docs files).
- **Pre-push hook:** Runs `pnpm build` to verify production builds before pushing.
- **VS Code:** Workspace settings are included in `.vscode/settings.json` for format-on-save (Prettier), ESLint auto-fix, import organization on save, Tailwind CSS IntelliSense, and workspace TypeScript SDK usage.

  Recommended VS Code extensions:
  - Prettier - Code formatter (`esbenp.prettier-vscode`)
  - ESLint (`dbaeumer.vscode-eslint`)
  - Tailwind CSS IntelliSense (`bradlc.vscode-tailwindcss`)

## Docker (Standalone Deployment)

`next.config.ts` is configured with `output: "standalone"` for minimal container images.

Build and run the production image:

```bash
docker build -t next-boilerplate .
docker run -p 3000:3000 next-boilerplate
```

> If you need to pass runtime environment variables, provide them at container startup (e.g. `docker run -p 3000:3000 --env-file .env.production next-boilerplate`).
