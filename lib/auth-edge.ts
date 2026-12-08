import { jwtVerify } from 'jose';

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable must be set in production');
}

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || 'fallback-secret-change-in-production'
);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface JWTPayload {
  userId: string;
  email: string;
  orgId: string;
}

export async function verifyToken(token: string): Promise<JWTPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    const userId = String(payload.userId ?? '');
    const email = String(payload.email ?? '');
    const orgId = String(payload.orgId ?? '');
    if (!UUID_REGEX.test(userId) || !email || !UUID_REGEX.test(orgId)) return null;
    return { userId, email, orgId };
  } catch {
    return null;
  }
}
