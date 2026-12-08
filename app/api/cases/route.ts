import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { generateEmbedding } from '@/lib/embeddings';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const cases = await sql`
      SELECT c.id, c.case_reference, c.analyst_name, c.analyst_decision, c.decision, c.evidence,
             c.policy_category, c.investigation_narrative, c.risk_assessment, c.decision_rationale,
             c.status, c.created_at, c.user_id, u.name as user_name
      FROM cases c
      JOIN users u ON u.id = c.user_id
      WHERE c.org_id = ${user.orgId}
      ORDER BY c.created_at DESC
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
    const policy_category = typeof body.policy_category === 'string' && body.policy_category.trim() && body.policy_category !== 'Auto'
      ? body.policy_category.trim()
      : null;
    const investigation_narrative = typeof body.investigation_narrative === 'string' ? body.investigation_narrative.trim() || null : null;
    const risk_assessment = typeof body.risk_assessment === 'string' ? body.risk_assessment.trim() || null : null;
    const decision_rationale = typeof body.decision_rationale === 'string' ? body.decision_rationale.trim() || null : null;

    if (!case_reference || !evidence || !decision) {
      return NextResponse.json({ error: 'Case reference, evidence, and decision are required' }, { status: 400 });
    }

    const rows = await sql`
      INSERT INTO cases (org_id, user_id, case_reference, evidence, analyst_name, analyst_decision, decision,
                         policy_category, investigation_narrative, risk_assessment, decision_rationale, status)
      VALUES (${user.orgId}, ${user.userId}, ${case_reference}, ${evidence}, ${analyst_name}, ${decision}, ${decision},
              ${policy_category}, ${investigation_narrative}, ${risk_assessment}, ${decision_rationale}, 'DRAFT')
      RETURNING id, case_reference, analyst_name, analyst_decision, decision, evidence, policy_category,
                investigation_narrative, risk_assessment, decision_rationale, status, created_at
    `;

    const newCase = rows[0];

    const embedding = await generateEmbedding(evidence);
    if (embedding.length > 0) {
      const vectorStr = `[${embedding.join(',')}]`;
      await sql`UPDATE cases SET embedding = ${vectorStr}::vector WHERE id = ${newCase.id}`;
    }

    return NextResponse.json({ case: newCase }, { status: 201 });
  } catch (error) {
    console.error('Create case error:', error);
    return NextResponse.json({ error: 'Failed to create case' }, { status: 500 });
  }
}
