import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { sql } from '@/lib/db';
import { createToken, setAuthCookie, isValidUUID } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const { allowed, retryAfterMs } = checkRateLimit(`login:${ip}`, 10, 60_000);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Too many login attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(retryAfterMs / 1000)) } }
      );
    }
    const { email, password } = await request.json();

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
    }

    const rows = await sql`SELECT id, email, name, password_hash FROM users WHERE email = ${email}`;
    if (rows.length === 0) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const user = rows[0];
    const valid = await bcrypt.compare(password, user.password_hash as string);
    if (!valid) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const userId = String(user.id);
    if (!isValidUUID(userId)) {
      return NextResponse.json(
        { error: 'Login failed: unexpected user id format.' },
        { status: 500 }
      );
    }

    // Look up the user's org (use their first/owner membership)
    const memberRows = await sql`
      SELECT org_id FROM memberships
      WHERE user_id = ${userId}
      ORDER BY role = 'owner' DESC, created_at ASC
      LIMIT 1
    `;

    if (memberRows.length === 0) {
      return NextResponse.json(
        { error: 'No organization found for this account. Please contact support.' },
        { status: 500 }
      );
    }

    const orgId = String(memberRows[0].org_id);

    const token = await createToken({ userId, email: String(user.email), orgId });
    setAuthCookie(token);

    return NextResponse.json({ user: { id: userId, email: user.email, name: user.name } });
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
