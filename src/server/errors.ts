import type { Context, Env, ValidationTargets } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class AppError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: ContentfulStatusCode,
    code: string,
    message: string,
    details?: unknown,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(
    code: string,
    message: string,
    details?: unknown,
  ): AppError {
    return new AppError(400, code, message, details);
  }

  static unauthorized(
    message = "Authentication required",
    code = "UNAUTHORIZED",
  ): AppError {
    return new AppError(401, code, message);
  }

  static forbidden(
    message = "Forbidden",
    code = "FORBIDDEN",
    details?: unknown,
  ): AppError {
    return new AppError(403, code, message, details);
  }

  static notFound(
    message = "Resource not found",
    code = "NOT_FOUND",
  ): AppError {
    return new AppError(404, code, message);
  }

  static conflict(code: string, message: string, details?: unknown): AppError {
    return new AppError(409, code, message, details);
  }

  static gone(code: string, message: string, details?: unknown): AppError {
    return new AppError(410, code, message, details);
  }
}

function statusToErrorCode(status: number): string {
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
      return status >= 500 ? "INTERNAL_SERVER_ERROR" : "HTTP_ERROR";
  }
}

export function handleAppError(err: Error, c: Context): Response {
  if (err instanceof AppError) {
    const body: ApiErrorBody = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };
    return c.json(body, err.status);
  }

  if (err instanceof HTTPException) {
    if (err.res) {
      return err.res;
    }

    const body: ApiErrorBody = {
      error: {
        code: statusToErrorCode(err.status),
        message: err.message || "Request failed",
      },
    };
    return c.json(body, err.status);
  }

  if (process.env.NODE_ENV !== "test") {
    console.error("Unhandled server error:", err);
  }

  const body: ApiErrorBody = {
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred",
    },
  };
  return c.json(body, 500);
}

export interface ValidationIssueSummary {
  path: string;
  message: string;
  code: string;
}

type ZodValidationHookResult<T, Target extends keyof ValidationTargets> = (
  | { success: true; data: T }
  | {
      success: false;
      error: {
        issues: ReadonlyArray<{
          path: ReadonlyArray<PropertyKey>;
          message: string;
          code?: string;
        }>;
      };
      data: T;
    }
) & { target: Target };

export function zodErrorHook<
  T,
  E extends Env,
  P extends string,
  Target extends keyof ValidationTargets,
>(result: ZodValidationHookResult<T, Target>, c: Context<E, P>) {
  if (result.success) {
    return;
  }

  const fieldErrors: Record<string, string[]> = {};
  const issues: ValidationIssueSummary[] = result.error.issues.map((issue) => {
    const path = issue.path.map((segment) => String(segment)).join(".");
    const key = path || "_root";
    fieldErrors[key] ??= [];
    fieldErrors[key].push(issue.message);

    return {
      path,
      message: issue.message,
      code: issue.code ?? "invalid",
    };
  });

  return c.json<ApiErrorBody, 400>(
    {
      error: {
        code: "VALIDATION_ERROR",
        message: issues[0]?.message ?? "Validation failed",
        details: {
          target: result.target,
          fieldErrors,
          issues,
        },
      },
    },
    400,
  );
}
