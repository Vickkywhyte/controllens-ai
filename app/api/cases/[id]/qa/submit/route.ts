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

    const caseRows = await sql`
      SELECT id FROM cases WHERE id = ${id} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }

    const reviews = await sql`
      SELECT id, status FROM qa_reviews
      WHERE case_id = ${id} AND reviewer_id = ${user.userId} AND org_id = ${user.orgId}
      ORDER BY created_at DESC LIMIT 1
    `;
    if (reviews.length === 0) {
      return NextResponse.json({ error: 'No QA review found for this case' }, { status: 404 });
    }
    if (reviews[0].status === 'SUBMITTED') {
      return NextResponse.json({ error: 'QA review already submitted' }, { status: 409 });
    }

    const reviewId = reviews[0].id;

    // Validate: all mandatory criteria must have a result
    const unresolved = await sql`
      SELECT c.criterion_name
      FROM qa_criteria c
      JOIN qa_reviews r ON r.scorecard_id = c.scorecard_id
      LEFT JOIN qa_answers a ON a.criterion_id = c.id AND a.qa_review_id = ${reviewId}
      WHERE r.id = ${reviewId} AND c.is_mandatory = true
        AND (a.result IS NULL OR a.result = '')
    `;

    if (unresolved.length > 0) {
      const names = unresolved.map((r) => r.criterion_name as string).join(', ');
      return NextResponse.json(
        { error: `Mandatory criteria not completed: ${names}` },
        { status: 400 }
      );
    }

    // Compute final outcome from mandatory criteria
    const mandatoryFails = await sql`
      SELECT COUNT(*)::int AS n
      FROM qa_answers a
      JOIN qa_criteria c ON c.id = a.criterion_id
      WHERE a.qa_review_id = ${reviewId} AND c.is_mandatory = true AND a.result = 'FAIL'
    `;

    const final_outcome = mandatoryFails[0].n > 0 ? 'FAIL' : 'PASS';

    await sql`
      UPDATE qa_reviews
      SET status = 'SUBMITTED', final_outcome = ${final_outcome}, submitted_at = NOW()
      WHERE id = ${reviewId}
    `;

    return NextResponse.json({ status: 'SUBMITTED', final_outcome });
  } catch (error) {
    console.error('Submit QA review error:', error);
    return NextResponse.json({ error: 'Failed to submit QA review' }, { status: 500 });
  }
}
