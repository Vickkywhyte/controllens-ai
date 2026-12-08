import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;

    const rows = await sql`
      SELECT id, status FROM cases
      WHERE id = ${id} AND org_id = ${user.orgId}
    `;

    if (rows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }

    if (rows[0].status !== 'DRAFT') {
      return NextResponse.json(
        { error: `Case cannot be submitted — current status is ${rows[0].status}` },
        { status: 409 }
      );
    }

    await sql`
      UPDATE cases SET status = 'SUBMITTED'
      WHERE id = ${id} AND org_id = ${user.orgId}
    `;

    return NextResponse.json({ status: 'SUBMITTED' });
  } catch (error) {
    console.error('Submit case error:', error);
    return NextResponse.json({ error: 'Failed to submit case' }, { status: 500 });
  }
}
