import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { sql } from '@/lib/db';
import { createToken, setAuthCookie, isValidUUID } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';

function slugify(email: string): string {
  return email.split('@')[0].toLowerCase().replace(/[^a-z0-9-]/g, '-');
}

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const { allowed, retryAfterMs } = checkRateLimit(`register:${ip}`, 5, 60_000);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(retryAfterMs / 1000)) } }
      );
    }
    const { fullName, email, password } = await req.json();

    if (!fullName || !email || !password || password.length < 8) {
      return NextResponse.json(
        { error: 'Full name, email, and password (min 8 chars) are required' },
        { status: 400 }
      );
    }

    const existing = await sql`SELECT id FROM users WHERE email = ${email}`;
    if (existing.length > 0) {
      return NextResponse.json({ error: 'User already exists' }, { status: 409 });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const userRows = await sql`
      INSERT INTO users (name, email, password_hash)
      VALUES (${fullName}, ${email}, ${passwordHash})
      RETURNING id, email, name
    `;
    const user = userRows[0];

    const userId = String(user.id);
    if (!isValidUUID(userId)) {
      console.error('DB returned a non-UUID user id:', user.id);
      return NextResponse.json(
        { error: 'Registration failed: unexpected user id format.' },
        { status: 500 }
      );
    }

    // Create a default personal organization for this user
    let slug = slugify(email);
    const slugConflict = await sql`SELECT id FROM organizations WHERE slug = ${slug}`;
    if (slugConflict.length > 0) {
      slug = `${slug}-${userId.slice(0, 8)}`;
    }

    const orgRows = await sql`
      INSERT INTO organizations (name, slug)
      VALUES (${fullName}, ${slug})
      RETURNING id
    `;
    const orgId = String(orgRows[0].id);

    // Create owner membership
    await sql`
      INSERT INTO memberships (user_id, org_id, role)
      VALUES (${userId}, ${orgId}, ${'owner'})
    `;

    const token = await createToken({ userId, email: String(user.email), orgId });
    setAuthCookie(token);

    return NextResponse.json({
      success: true,
      user: { id: userId, email: user.email, name: user.name },
    });
  } catch (error) {
    console.error('Register error:', error);
    return NextResponse.json({ error: 'Registration failed' }, { status: 500 });
  }
}
