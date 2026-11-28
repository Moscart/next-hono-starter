import { eq } from "drizzle-orm";
import { getDb, users } from "@/db";
import { AppError } from "@/server/errors";
import type { UpdateProfileInput } from "@/shared/schemas/auth.schema";
import type { AuthSession, AuthUser } from "@/shared/types/auth";
import { getAuth } from "./auth";

export interface AuthSessionResult {
  user: AuthUser;
  session: AuthSession;
}

export interface AuthAdapter {
  getSessionFromHeaders(headers: Headers): Promise<AuthSessionResult | null>;
}

export type UpdateUserProfileFn = (
  userId: string,
  input: UpdateProfileInput,
) => Promise<AuthUser>;

interface RawBetterAuthSessionResult {
  user: {
    id: string;
    email: string;
    name: string;
    image?: string | null;
    [key: string]: unknown;
  };
  session: {
    id: string;
    userId: string;
    expiresAt: Date | string;
    [key: string]: unknown;
  };
}

export function mapAuthSessionResult(
  raw: RawBetterAuthSessionResult | null | undefined,
): AuthSessionResult | null {
  if (!raw) {
    return null;
  }

  return {
    user: {
      id: raw.user.id,
      email: raw.user.email,
      name: raw.user.name,
      image: raw.user.image ?? null,
    },
    session: {
      id: raw.session.id,
      userId: raw.session.userId,
      expiresAt:
        raw.session.expiresAt instanceof Date
          ? raw.session.expiresAt
          : new Date(raw.session.expiresAt),
    },
  };
}

export const authAdapter: AuthAdapter = {
  async getSessionFromHeaders(
    headers: Headers,
  ): Promise<AuthSessionResult | null> {
    if (!headers.get("cookie") && !headers.get("authorization")) {
      return null;
    }

    const result = await getAuth().api.getSession({ headers });
    return mapAuthSessionResult(result);
  },
};

export async function updateUserProfile(
  userId: string,
  input: UpdateProfileInput,
): Promise<AuthUser> {
  const db = getDb();
  const normalizedImage =
    input.image === undefined
      ? undefined
      : input.image === null || input.image.trim() === ""
        ? null
        : input.image.trim();

  const [updated] = await db
    .update(users)
    .set({
      name: input.name,
      ...(normalizedImage !== undefined ? { image: normalizedImage } : {}),
    })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      email: users.email,
      name: users.name,
      image: users.image,
    });

  if (!updated) {
    throw AppError.notFound("User not found");
  }

  return {
    id: updated.id,
    email: updated.email,
    name: updated.name,
    image: updated.image ?? null,
  };
}
