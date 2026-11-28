import { describe, expect, it } from "vitest";
import { sanitizeCallbackUrl } from "@/features/auth/safe-redirect";
import { ME_QUERY_KEY } from "@/features/auth/hooks";
import { validateLoginInput } from "@/features/auth/components/LoginForm";
import { validateRegisterInput } from "@/features/auth/components/RegisterForm";
import { apiClient, ApiClientError, unwrapApiResponse } from "@/lib/api-client";
import { app } from "@/server/app";

describe("sanitizeCallbackUrl", () => {
  it("allows safe internal paths including query strings and fragments", () => {
    expect(sanitizeCallbackUrl("/dashboard")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/invite/abc")).toBe("/invite/abc");
    expect(sanitizeCallbackUrl("/settings/roles?tab=assignments")).toBe(
      "/settings/roles?tab=assignments",
    );
    expect(sanitizeCallbackUrl("/settings?tab=profile#avatar")).toBe(
      "/settings?tab=profile#avatar",
    );
    expect(sanitizeCallbackUrl("  /invite/abc  ")).toBe("/invite/abc");
  });

  it("rejects open-redirect and unsafe URLs back to /dashboard", () => {
    expect(sanitizeCallbackUrl(null)).toBe("/dashboard");
    expect(sanitizeCallbackUrl(undefined)).toBe("/dashboard");
    expect(sanitizeCallbackUrl("")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("   ")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("https://evil.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("http://evil.com/dashboard")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("//evil.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("//evil.com/invite")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("///evil.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/\\evil.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("\\\\evil.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("javascript:alert(1)")).toBe("/dashboard");
    expect(
      sanitizeCallbackUrl("data:text/html,<script>alert(1)</script>"),
    ).toBe("/dashboard");
    expect(sanitizeCallbackUrl("vbscript:msgbox(1)")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("dashboard")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/\tevil.com")).toBe("/dashboard");
  });

  it("supports a safe custom fallback and ignores unsafe fallbacks", () => {
    expect(sanitizeCallbackUrl("https://evil.com", "/settings")).toBe(
      "/settings",
    );
    expect(sanitizeCallbackUrl("https://evil.com", "//evil.com")).toBe(
      "/dashboard",
    );
  });
});

describe("apiClient & unwrapApiResponse", () => {
  it("unwraps JSON payload on 2xx responses including Hono app responses", async () => {
    const res = await app.request("/api/health");
    const data = await unwrapApiResponse<{ status: string }>(res);
    expect(data).toEqual({ status: "ok" });
  });

  it("handles 204 No Content responses cleanly", async () => {
    const res = new Response(null, { status: 204 });
    const data = await unwrapApiResponse<void>(res);
    expect(data).toBeUndefined();
  });

  it("throws ApiClientError with parsed status, code, message, and details from error envelope", async () => {
    const envelopeRes = new Response(
      JSON.stringify({
        error: {
          code: "VALIDATION_ERROR",
          message: "Name is required",
          details: { fieldErrors: { name: ["Name is required"] } },
        },
      }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      },
    );

    let caught: unknown;
    try {
      await unwrapApiResponse(envelopeRes);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught).toBeInstanceOf(ApiClientError);
    expect(caught).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Name is required",
      details: { fieldErrors: { name: ["Name is required"] } },
    });

    const unauthRes = await app.request("/api/me");
    await expect(unwrapApiResponse(unauthRes)).rejects.toMatchObject({
      name: "ApiClientError",
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required",
    });
  });

  it("throws ApiClientError with fallback code and message on non-JSON error responses", async () => {
    const htmlRes = new Response("Bad Gateway", {
      status: 502,
      statusText: "Bad Gateway",
      headers: { "Content-Type": "text/plain" },
    });

    await expect(unwrapApiResponse(htmlRes)).rejects.toMatchObject({
      name: "ApiClientError",
      status: 502,
      code: "HTTP_502",
      message: "Bad Gateway",
    });
  });

  it("exposes relative RPC paths and ME_QUERY_KEY", () => {
    expect(apiClient.api.health.$path()).toBe("/api/health");
    expect(apiClient.api.me.$path()).toBe("/api/me");
    expect(ME_QUERY_KEY).toEqual(["me"]);
  });
});

describe("auth form input validation", () => {
  it("rejects whitespace-only email and empty password in validateLoginInput", () => {
    expect(
      validateLoginInput({ email: "   ", password: "secret" }),
    ).toMatchObject({ field: "email" });
    expect(
      validateLoginInput({ email: "ada@example.com", password: "" }),
    ).toMatchObject({ field: "password" });
    expect(
      validateLoginInput({ email: "ada@example.com", password: "secret" }),
    ).toBeNull();
  });

  it("rejects whitespace-only name or email and invalid password in validateRegisterInput", () => {
    expect(
      validateRegisterInput({
        name: "   ",
        email: "ada@example.com",
        password: "password123",
      }),
    ).toMatchObject({ field: "name" });
    expect(
      validateRegisterInput({
        name: "Ada Lovelace",
        email: "\t ",
        password: "password123",
      }),
    ).toMatchObject({ field: "email" });
    expect(
      validateRegisterInput({
        name: "Ada Lovelace",
        email: "ada@example.com",
        password: "",
      }),
    ).toMatchObject({ field: "password" });
    expect(
      validateRegisterInput({
        name: "Ada Lovelace",
        email: "ada@example.com",
        password: "short",
      }),
    ).toMatchObject({ field: "password" });
    expect(
      validateRegisterInput({
        name: "Ada Lovelace",
        email: "ada@example.com",
        password: "password123",
      }),
    ).toBeNull();
  });
});
