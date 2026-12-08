import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;

    const scRows = await sql`
      SELECT id FROM qa_scorecards WHERE id = ${id} AND org_id = ${user.orgId}
    `;
    if (scRows.length === 0) {
      return NextResponse.json({ error: 'Scorecard not found' }, { status: 404 });
    }

    const criteria = await sql`
      SELECT id, scorecard_id, criterion_name, description, weight, is_mandatory, sort_order
      FROM qa_criteria
      WHERE scorecard_id = ${id}
      ORDER BY sort_order ASC
    `;

    return NextResponse.json({ criteria });
  } catch (error) {
    console.error('Get criteria error:', error);
    return NextResponse.json({ error: 'Failed to load criteria' }, { status: 500 });
  }
}
