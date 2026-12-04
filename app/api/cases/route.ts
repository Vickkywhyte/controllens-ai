import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const cases = await sql`
      SELECT id, case_reference, analyst_name, decision, evidence, created_at
      FROM cases
      WHERE user_id = ${user.userId}
      ORDER BY created_at DESC
    `;

    return NextResponse.json({ cases });
  } catch (error) {
    console.error('Get cases error:', error);
    return NextResponse.json({ error: 'Failed to load cases' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json();
    const case_reference = typeof body.case_reference === 'string' ? body.case_reference.trim() : '';
    const evidence = typeof body.evidence === 'string' ? body.evidence.trim() : '';
    const decision = typeof body.decision === 'string' ? body.decision.trim() : '';
    const analyst_name = typeof body.analyst_name === 'string' ? body.analyst_name.trim() || null : null;

    if (!case_reference || !evidence || !decision) {
      return NextResponse.json({ error: 'Case reference, evidence, and decision are required' }, { status: 400 });
    }

    const rows = await sql`
      INSERT INTO cases (user_id, case_reference, evidence, analyst_name, decision)
      VALUES (${user.userId}, ${case_reference}, ${evidence}, ${analyst_name}, ${decision})
      RETURNING id, case_reference, analyst_name, decision, evidence, created_at
    `;

    return NextResponse.json({ case: rows[0] }, { status: 201 });
  } catch (error) {
    console.error('Create case error:', error);
    return NextResponse.json({ error: 'Failed to create case' }, { status: 500 });
  }
}
