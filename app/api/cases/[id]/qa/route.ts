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

    const reviews = await sql`
      SELECT r.id, r.case_id, r.reviewer_id, r.scorecard_id, r.overall_score,
             r.final_outcome, r.status, r.submitted_at, r.created_at,
             u.name AS reviewer_name, s.name AS scorecard_name
      FROM qa_reviews r
      JOIN users u ON u.id = r.reviewer_id
      JOIN qa_scorecards s ON s.id = r.scorecard_id
      WHERE r.case_id = ${id} AND r.org_id = ${user.orgId}
      ORDER BY r.created_at DESC
    `;

    if (reviews.length === 0) {
      return NextResponse.json({ review: null });
    }

    const review = reviews[0];

    const answers = await sql`
      SELECT a.id, a.qa_review_id, a.criterion_id, a.result, a.reviewer_comment, a.created_at
      FROM qa_answers a
      WHERE a.qa_review_id = ${review.id}
      ORDER BY a.created_at ASC
    `;

    return NextResponse.json({ review: { ...review, answers } });
  } catch (error) {
    console.error('Get QA review error:', error);
    return NextResponse.json({ error: 'Failed to load QA review' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;

    const caseRows = await sql`
      SELECT id, status FROM cases WHERE id = ${id} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }

    const body = await request.json();
    const scorecard_id = typeof body.scorecard_id === 'string' ? body.scorecard_id : '';
    const answers = Array.isArray(body.answers) ? body.answers : [];

    if (!scorecard_id) {
      return NextResponse.json({ error: 'scorecard_id is required' }, { status: 400 });
    }

    // Validate scorecard belongs to this org
    const scCheck = await sql`
      SELECT id FROM qa_scorecards WHERE id = ${scorecard_id} AND org_id = ${user.orgId}
    `;
    if (scCheck.length === 0) {
      return NextResponse.json({ error: 'Scorecard not found' }, { status: 404 });
    }

    // Check if a draft review already exists for this user + case
    const existing = await sql`
      SELECT id FROM qa_reviews
      WHERE case_id = ${id} AND reviewer_id = ${user.userId} AND org_id = ${user.orgId} AND status = 'DRAFT'
    `;

    let reviewId: string;

    if (existing.length > 0) {
      reviewId = existing[0].id;
    } else {
      const rows = await sql`
        INSERT INTO qa_reviews (org_id, case_id, reviewer_id, scorecard_id, status)
        VALUES (${user.orgId}, ${id}, ${user.userId}, ${scorecard_id}, 'DRAFT')
        RETURNING id
      `;
      reviewId = rows[0].id;
    }

    // Load valid criterion IDs for this scorecard
    const validCriteria = await sql`
      SELECT id FROM qa_criteria WHERE scorecard_id = ${scorecard_id}
    `;
    const validCriterionIds = new Set(validCriteria.map((c) => c.id as string));

    // Upsert answers: delete existing then re-insert
    if (answers.length > 0) {
      await sql`DELETE FROM qa_answers WHERE qa_review_id = ${reviewId}`;

      for (const a of answers) {
        const criterion_id = typeof a.criterion_id === 'string' ? a.criterion_id : '';
        const result = ['PASS', 'FAIL', 'PARTIAL', 'NA'].includes(a.result) ? a.result : null;
        const comment = typeof a.reviewer_comment === 'string' ? a.reviewer_comment.trim() || null : null;

        if (!criterion_id || !validCriterionIds.has(criterion_id)) continue;

        await sql`
          INSERT INTO qa_answers (qa_review_id, criterion_id, result, reviewer_comment)
          VALUES (${reviewId}, ${criterion_id}, ${result}, ${comment})
        `;
      }
    }

    // Calculate overall score
    const scoreRows = await sql`
      SELECT
        SUM(CASE WHEN a.result = 'PASS' THEN c.weight ELSE 0 END) AS pass_weight,
        SUM(CASE WHEN a.result = 'PARTIAL' THEN c.weight * 0.5 ELSE 0 END) AS partial_weight,
        SUM(CASE WHEN a.result != 'NA' AND a.result IS NOT NULL THEN c.weight ELSE 0 END) AS total_weight
      FROM qa_answers a
      JOIN qa_criteria c ON c.id = a.criterion_id
      WHERE a.qa_review_id = ${reviewId}
    `;

    const { pass_weight, partial_weight, total_weight } = scoreRows[0];
    const overall = total_weight > 0
      ? Math.round(((Number(pass_weight) + Number(partial_weight)) / Number(total_weight)) * 100)
      : null;

    if (overall !== null) {
      await sql`UPDATE qa_reviews SET overall_score = ${overall} WHERE id = ${reviewId}`;
    }

    return NextResponse.json({ review_id: reviewId, overall_score: overall });
  } catch (error) {
    console.error('Save QA review error:', error);
    return NextResponse.json({ error: 'Failed to save QA review' }, { status: 500 });
  }
}
