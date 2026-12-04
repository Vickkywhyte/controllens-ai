import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { sql } from '@/lib/db';
import { createToken, setAuthCookie, isValidUUID } from '@/lib/auth';

export async function POST(req: Request) {
  try {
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

    const result = await sql`
      INSERT INTO users (name, email, password_hash)
      VALUES (${fullName}, ${email}, ${passwordHash})
      RETURNING id, email, name
    `;

    const user = result[0];

    // Explicitly convert and validate before embedding in the JWT
    const userId = String(user.id);
    if (!isValidUUID(userId)) {
      console.error('DB returned a non-UUID user id:', user.id);
      return NextResponse.json(
        { error: 'Registration failed: unexpected user id format. Please run the UUID migration.' },
        { status: 500 }
      );
    }

    const token = await createToken({ userId, email: String(user.email) });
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
