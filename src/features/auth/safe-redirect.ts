const DEFAULT_FALLBACK = "/dashboard";
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

function normalizeFallback(fallback: string): string {
  const trimmed = fallback.trim();
  if (
    !trimmed ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    CONTROL_CHAR_RE.test(trimmed)
  ) {
    return DEFAULT_FALLBACK;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (
      parsed.origin !== "http://localhost" ||
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("//")
    ) {
      return DEFAULT_FALLBACK;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return DEFAULT_FALLBACK;
  }
}

/**
 * Validates that a callbackUrl stays on the same origin as an internal relative path.
 * Rejects protocol-relative URLs, external origins, backslashes, and dangerous schemes.
 */
export function sanitizeCallbackUrl(
  callbackUrl: string | null | undefined,
  fallback = DEFAULT_FALLBACK,
): string {
  const safeFallback = normalizeFallback(fallback);

  if (typeof callbackUrl !== "string") {
    return safeFallback;
  }

  const trimmed = callbackUrl.trim();
  if (
    !trimmed ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    CONTROL_CHAR_RE.test(trimmed)
  ) {
    return safeFallback;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (
      parsed.origin !== "http://localhost" ||
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("//")
    ) {
      return safeFallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return safeFallback;
  }
}
