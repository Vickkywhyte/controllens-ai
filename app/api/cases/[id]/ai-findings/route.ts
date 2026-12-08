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

    const caseRows = await sql`
      SELECT id FROM cases WHERE id = ${id} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }

    // Get the latest completed AI run for this case
    const runs = await sql`
      SELECT id, model, prompt_version, status, token_usage, processing_time_ms,
             error_message, started_at, completed_at, created_at
      FROM ai_runs
      WHERE case_id = ${id} AND org_id = ${user.orgId}
      ORDER BY created_at DESC
      LIMIT 1
    `;

    if (runs.length === 0) {
      return NextResponse.json({ ai_run: null, findings: [] });
    }

    const aiRun = runs[0];

    const findings = await sql`
      SELECT f.id, f.ai_run_id, f.criterion_id, f.outcome, f.explanation,
             f.policy_reference, f.evidence_reference, f.confidence, f.created_at,
             c.criterion_name
      FROM ai_findings f
      JOIN qa_criteria c ON c.id = f.criterion_id
      WHERE f.ai_run_id = ${aiRun.id}
      ORDER BY c.sort_order ASC
    `;

    return NextResponse.json({ ai_run: aiRun, findings });
  } catch (error) {
    console.error('Get AI findings error:', error);
    return NextResponse.json({ error: 'Failed to load AI findings' }, { status: 500 });
  }
}
