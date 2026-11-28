export interface AuthUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
}

export interface AuthSession {
  id: string;
  userId: string;
  expiresAt: Date;
}
