import Link from "next/link";
import { ArrowRight, KeyRound, Layers, ShieldCheck, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const HIGHLIGHTS = [
  {
    icon: Zap,
    title: "Typed Hono RPC",
    description:
      "Web-standard Hono backend with Zod validation and end-to-end typed client calls via hc<AppType>.",
  },
  {
    icon: KeyRound,
    title: "Neutral Auth Boundary",
    description:
      "Better Auth with Email/Password and env-driven Google & GitHub OAuth isolated behind a clean adapter.",
  },
  {
    icon: ShieldCheck,
    title: "Modular Access Control",
    description:
      "Optional Multi-Tenancy and Hybrid RBAC modules that strip cleanly into four verified output modes.",
  },
  {
    icon: Layers,
    title: "Next.js 16 + TanStack Query",
    description:
      "Cache Components-ready App Router architecture paired with shadcn/ui primitives on Tailwind CSS v4.",
  },
] as const;

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-base font-semibold tracking-tight"
          >
            <span className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
              NH
            </span>
            <span>Next Hono Starter</span>
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/register">Create account</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/dashboard">Dashboard</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-12 px-4 py-16 sm:px-6">
        <section className="mx-auto flex max-w-3xl flex-col items-center gap-6 text-center">
          <Badge variant="secondary">Next.js 16 · Hono · Drizzle ORM</Badge>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            Production full-stack starter, ready to adapt in minutes.
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Ship multi-tenant B2B SaaS or single-tenant applications with a
            cleanly isolated Hono API, PostgreSQL via Drizzle ORM, Better Auth,
            TanStack Query, and accessible shadcn/ui components.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button asChild size="lg">
              <Link href="/dashboard">
                <span>Open Dashboard</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild variant="ghost" size="lg">
              <Link href="/register">Create account</Link>
            </Button>
          </div>
        </section>

        <section
          aria-label="Core capabilities"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} className="gap-3 py-5">
                <CardHeader className="gap-2 px-5">
                  <div className="inline-flex size-9 items-center justify-center rounded-lg bg-muted text-foreground">
                    <Icon className="size-4" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base">{item.title}</CardTitle>
                </CardHeader>
                <CardContent className="px-5">
                  <CardDescription className="leading-relaxed">
                    {item.description}
                  </CardDescription>
                </CardContent>
              </Card>
            );
          })}
        </section>
      </main>
    </div>
  );
}
