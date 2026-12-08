import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

// POST: Resolve a comparison item discrepancy
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id: comparisonItemId } = await params;
    const body = await request.json();
    const { resolution, explanation } = body;

    const validResolutions = ['AGREE_WITH_AI', 'DISAGREE_WITH_AI', 'PARTIALLY_AGREE', 'INSUFFICIENT_EVIDENCE'];
    if (!resolution || !validResolutions.includes(resolution)) {
      return NextResponse.json({ error: `Invalid resolution. Must be one of: ${validResolutions.join(', ')}` }, { status: 400 });
    }

    // Verify the comparison item exists and belongs to user's org
    const itemRows = await sql`
      SELECT ci.id, ci.comparison_id, ci.comparison_outcome
      FROM comparison_items ci
      JOIN assessment_comparisons ac ON ac.id = ci.comparison_id
      WHERE ci.id = ${comparisonItemId} AND ac.org_id = ${user.orgId}
    `;
    if (itemRows.length === 0) {
      return NextResponse.json({ error: 'Comparison item not found' }, { status: 404 });
    }

    // Check for existing resolution — upsert
    const existingRes = await sql`
      SELECT id FROM finding_resolutions WHERE comparison_item_id = ${comparisonItemId}
    `;

    if (existingRes.length > 0) {
      await sql`
        UPDATE finding_resolutions
        SET resolution = ${resolution},
            explanation = ${explanation || null},
            resolved_by = ${user.userId},
            resolved_at = NOW()
        WHERE comparison_item_id = ${comparisonItemId}
      `;
      return NextResponse.json({
        resolution_id: existingRes[0].id,
        updated: true,
      });
    }

    const resRows = await sql`
      INSERT INTO finding_resolutions (comparison_item_id, resolution, explanation, resolved_by)
      VALUES (${comparisonItemId}, ${resolution}, ${explanation || null}, ${user.userId})
      RETURNING id
    `;

    return NextResponse.json({
      resolution_id: resRows[0].id,
      updated: false,
    });
  } catch (error) {
    console.error('Resolve comparison error:', error);
    return NextResponse.json({ error: 'Failed to save resolution' }, { status: 500 });
  }
}
