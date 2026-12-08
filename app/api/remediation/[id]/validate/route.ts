import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;

    const existing = await sql`
      SELECT id, status FROM remediation_actions WHERE id = ${id} AND org_id = ${user.orgId}
    `;
    if (existing.length === 0) {
      return NextResponse.json({ error: 'Remediation action not found' }, { status: 404 });
    }

    if (existing[0].status !== 'PENDING_VALIDATION') {
      return NextResponse.json(
        { error: 'Only actions in PENDING_VALIDATION status can be validated' },
        { status: 400 }
      );
    }

    const body = await request.json();
    const { validation_notes } = body;

    await sql`
      UPDATE remediation_actions SET
        status = 'COMPLETED',
        validation_notes = ${validation_notes || null},
        closed_at = NOW()
      WHERE id = ${id} AND org_id = ${user.orgId}
    `;

    const updated = await sql`
      SELECT ra.*, c.case_reference, u.name as assignee_name
      FROM remediation_actions ra
      JOIN cases c ON c.id = ra.case_id
      JOIN users u ON u.id = ra.assigned_to
      WHERE ra.id = ${id}
    `;

    return NextResponse.json(updated[0]);
  } catch (error) {
    console.error('Validate remediation error:', error);
    const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : (error as Error).message;
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
