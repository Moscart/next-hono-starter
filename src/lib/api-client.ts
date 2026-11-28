import { hc, type ClientResponse } from "hono/client";
import type { ResponseFormat } from "hono/types";
import type { SuccessStatusCode } from "hono/utils/http-status";
import type { AppType } from "@/server/app";
import type { ApiErrorBody } from "@/server/errors";

/**
 * Typed Hono RPC client configured for same-origin requests with session cookies.
 */
export const apiClient = hc<AppType>("/", {
  init: {
    credentials: "include",
  },
});

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    details?: unknown;
  }) {
    super(options.message);
    this.name = "ApiClientError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
  }
}

export type UnwrapClientResponse<R> =
  R extends ClientResponse<infer T, infer S, "json">
    ? S extends SuccessStatusCode
      ? T
      : never
    : never;

function statusToFallbackCode(status: number): string {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 410:
      return "GONE";
    case 422:
      return "UNPROCESSABLE_ENTITY";
    case 429:
      return "TOO_MANY_REQUESTS";
    default:
      return `HTTP_${status}`;
  }
}

function isApiErrorEnvelope(value: unknown): value is ApiErrorBody {
  if (!value || typeof value !== "object") {
    return false;
  }
  const record = value as { error?: unknown };
  if (!record.error || typeof record.error !== "object") {
    return false;
  }
  const errObj = record.error as { code?: unknown; message?: unknown };
  return typeof errObj.code === "string" && typeof errObj.message === "string";
}

function extractFlatErrorFields(
  value: unknown,
): { code?: string; message?: string; details?: unknown } | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
  if (typeof record.message === "string") {
    return {
      code: typeof record.code === "string" ? record.code : undefined,
      message: record.message,
      details: record.details,
    };
  }
  return null;
}

/**
 * Unwraps a Hono RPC / Fetch response, returning parsed JSON on 2xx or throwing
 * a normalized `ApiClientError` parsed from the Hono JSON error envelope.
 */
export async function unwrapApiResponse<
  R extends ClientResponse<unknown, number, ResponseFormat>,
>(res: R): Promise<UnwrapClientResponse<R>>;
export async function unwrapApiResponse<T = unknown>(
  res: Response | ClientResponse<unknown, number, ResponseFormat>,
): Promise<T>;
export async function unwrapApiResponse<T = unknown>(
  res: Response | ClientResponse<unknown, number, ResponseFormat>,
): Promise<T> {
  if (!res.ok) {
    let rawText = "";
    try {
      rawText = await res.text();
    } catch {
      rawText = "";
    }

    if (rawText) {
      try {
        const parsed: unknown = JSON.parse(rawText);
        if (isApiErrorEnvelope(parsed)) {
          throw new ApiClientError({
            status: res.status,
            code: parsed.error.code,
            message: parsed.error.message,
            details: parsed.error.details,
          });
        }

        const flat = extractFlatErrorFields(parsed);
        if (flat?.message) {
          throw new ApiClientError({
            status: res.status,
            code: flat.code ?? statusToFallbackCode(res.status),
            message: flat.message,
            details: flat.details,
          });
        }
      } catch (err) {
        if (err instanceof ApiClientError) {
          throw err;
        }
      }
    }

    throw new ApiClientError({
      status: res.status,
      code: statusToFallbackCode(res.status),
      message:
        rawText.trim() ||
        res.statusText ||
        `Request failed with status ${res.status}`,
    });
  }

  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return undefined as T;
  }

  const text = await res.text();
  if (!text.trim()) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}
