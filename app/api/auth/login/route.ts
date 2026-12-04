import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { sql } from '@/lib/db';
import { createToken, setAuthCookie, isValidUUID } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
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
        { error: 'Login failed: unexpected user id format. Please run the UUID migration.' },
        { status: 500 }
      );
    }

    const token = await createToken({ userId, email: String(user.email) });
    setAuthCookie(token);

    return NextResponse.json({ user: { id: userId, email: user.email, name: user.name } });
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
