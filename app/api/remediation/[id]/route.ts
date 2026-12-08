import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  OPEN: ['IN_PROGRESS'],
  IN_PROGRESS: ['PENDING_VALIDATION', 'OPEN'],
  PENDING_VALIDATION: [],
  COMPLETED: [],
  OVERDUE: ['IN_PROGRESS'],
};

export async function PUT(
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

    const body = await request.json();
    const { status, description, root_cause, assigned_to, due_date } = body;

    if (status) {
      const currentStatus = existing[0].status as string;
      const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
      if (!allowed.includes(status)) {
        return NextResponse.json(
          { error: `Cannot transition from ${currentStatus} to ${status}. Allowed: ${allowed.join(', ') || 'none (use validate endpoint)'}` },
          { status: 400 }
        );
      }
    }

    if (assigned_to) {
      const memberRows = await sql`
        SELECT id FROM memberships WHERE user_id = ${assigned_to} AND org_id = ${user.orgId}
      `;
      if (memberRows.length === 0) {
        return NextResponse.json({ error: 'Assigned user is not a member of this organization' }, { status: 400 });
      }
    }

    await sql`
      UPDATE remediation_actions SET
        status = COALESCE(${status || null}, status),
        description = COALESCE(${description || null}, description),
        root_cause = COALESCE(${root_cause || null}, root_cause),
        assigned_to = COALESCE(${assigned_to || null}, assigned_to),
        due_date = COALESCE(${due_date || null}, due_date)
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
    console.error('Update remediation error:', error);
    const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : (error as Error).message;
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
