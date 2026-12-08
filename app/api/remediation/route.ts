import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const statusFilter = searchParams.get('status');
    const caseId = searchParams.get('case_id');

    let rows;
    if (statusFilter && caseId) {
      rows = await sql`
        SELECT ra.*, c.case_reference, u.name as assignee_name
        FROM remediation_actions ra
        JOIN cases c ON c.id = ra.case_id
        JOIN users u ON u.id = ra.assigned_to
        WHERE ra.org_id = ${user.orgId}
          AND ra.status = ${statusFilter}
          AND ra.case_id = ${caseId}
        ORDER BY ra.due_date ASC NULLS LAST, ra.created_at DESC
      `;
    } else if (statusFilter) {
      rows = await sql`
        SELECT ra.*, c.case_reference, u.name as assignee_name
        FROM remediation_actions ra
        JOIN cases c ON c.id = ra.case_id
        JOIN users u ON u.id = ra.assigned_to
        WHERE ra.org_id = ${user.orgId} AND ra.status = ${statusFilter}
        ORDER BY ra.due_date ASC NULLS LAST, ra.created_at DESC
      `;
    } else if (caseId) {
      rows = await sql`
        SELECT ra.*, c.case_reference, u.name as assignee_name
        FROM remediation_actions ra
        JOIN cases c ON c.id = ra.case_id
        JOIN users u ON u.id = ra.assigned_to
        WHERE ra.org_id = ${user.orgId} AND ra.case_id = ${caseId}
        ORDER BY ra.due_date ASC NULLS LAST, ra.created_at DESC
      `;
    } else {
      rows = await sql`
        SELECT ra.*, c.case_reference, u.name as assignee_name
        FROM remediation_actions ra
        JOIN cases c ON c.id = ra.case_id
        JOIN users u ON u.id = ra.assigned_to
        WHERE ra.org_id = ${user.orgId}
        ORDER BY ra.due_date ASC NULLS LAST, ra.created_at DESC
      `;
    }

    return NextResponse.json({ actions: rows });
  } catch (error) {
    console.error('List remediation error:', error);
    const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : (error as Error).message;
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json();
    const { case_id, comparison_item_id, description, root_cause, assigned_to, due_date } = body;

    if (!case_id || !description || !assigned_to) {
      return NextResponse.json(
        { error: 'case_id, description, and assigned_to are required' },
        { status: 400 }
      );
    }

    const caseRows = await sql`
      SELECT id FROM cases WHERE id = ${case_id} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }

    const memberRows = await sql`
      SELECT id FROM memberships WHERE user_id = ${assigned_to} AND org_id = ${user.orgId}
    `;
    if (memberRows.length === 0) {
      return NextResponse.json({ error: 'Assigned user is not a member of this organization' }, { status: 400 });
    }

    if (comparison_item_id) {
      const itemRows = await sql`
        SELECT ci.id FROM comparison_items ci
        JOIN assessment_comparisons ac ON ac.id = ci.comparison_id
        WHERE ci.id = ${comparison_item_id} AND ac.org_id = ${user.orgId}
      `;
      if (itemRows.length === 0) {
        return NextResponse.json({ error: 'Comparison item not found' }, { status: 404 });
      }
    }

    const rows = await sql`
      INSERT INTO remediation_actions (org_id, case_id, comparison_item_id, description, root_cause, assigned_to, due_date)
      VALUES (${user.orgId}, ${case_id}, ${comparison_item_id || null}, ${description}, ${root_cause || null}, ${assigned_to}, ${due_date || null})
      RETURNING id, status, created_at
    `;

    return NextResponse.json(rows[0], { status: 201 });
  } catch (error) {
    console.error('Create remediation error:', error);
    const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : (error as Error).message;
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
