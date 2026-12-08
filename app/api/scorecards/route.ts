import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const scorecards = await sql`
      SELECT s.id, s.name, s.review_type, s.description, s.created_at,
             (SELECT COUNT(*)::int FROM qa_criteria c WHERE c.scorecard_id = s.id) AS criteria_count
      FROM qa_scorecards s
      WHERE s.org_id = ${user.orgId}
      ORDER BY s.created_at ASC
    `;

    return NextResponse.json({ scorecards });
  } catch (error) {
    console.error('Get scorecards error:', error);
    return NextResponse.json({ error: 'Failed to load scorecards' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json();
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const review_type = typeof body.review_type === 'string' ? body.review_type.trim() : 'standard';
    const description = typeof body.description === 'string' ? body.description.trim() || null : null;
    const criteria = Array.isArray(body.criteria) ? body.criteria : [];

    if (!name) {
      return NextResponse.json({ error: 'Scorecard name is required' }, { status: 400 });
    }

    const scRows = await sql`
      INSERT INTO qa_scorecards (org_id, name, review_type, description)
      VALUES (${user.orgId}, ${name}, ${review_type}, ${description})
      RETURNING id, name, review_type, description, created_at
    `;
    const scorecard = scRows[0];

    for (let i = 0; i < criteria.length; i++) {
      const c = criteria[i];
      const cName = typeof c.criterion_name === 'string' ? c.criterion_name.trim() : '';
      if (!cName) continue;
      const cDesc = typeof c.description === 'string' ? c.description.trim() || null : null;
      const weight = typeof c.weight === 'number' ? c.weight : 1;
      const mandatory = typeof c.is_mandatory === 'boolean' ? c.is_mandatory : false;

      await sql`
        INSERT INTO qa_criteria (scorecard_id, criterion_name, description, weight, is_mandatory, sort_order)
        VALUES (${scorecard.id}, ${cName}, ${cDesc}, ${weight}, ${mandatory}, ${i + 1})
      `;
    }

    return NextResponse.json({ scorecard }, { status: 201 });
  } catch (error) {
    console.error('Create scorecard error:', error);
    return NextResponse.json({ error: 'Failed to create scorecard' }, { status: 500 });
  }
}
