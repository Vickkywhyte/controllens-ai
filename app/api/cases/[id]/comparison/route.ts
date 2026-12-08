import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

function computeOutcome(qaResult: string | null, aiOutcome: string | null): string {
  if (!qaResult && !aiOutcome) return 'INCONCLUSIVE';
  if (qaResult && !aiOutcome) return 'HUMAN_ONLY_FINDING';
  if (!qaResult && aiOutcome) return 'AI_ONLY_FINDING';
  if (qaResult === aiOutcome) return 'AGREEMENT';
  if (
    (qaResult === 'PASS' && aiOutcome === 'FAIL') ||
    (qaResult === 'FAIL' && aiOutcome === 'PASS')
  ) return 'CONTRADICTION';
  return 'DIFFERENCE';
}

function explainOutcome(criterion: string, qaResult: string | null, aiOutcome: string | null, outcome: string): string {
  switch (outcome) {
    case 'AGREEMENT':
      return `Both QA reviewer and AI assessed "${criterion}" as ${qaResult}.`;
    case 'CONTRADICTION':
      return `QA reviewer assessed "${criterion}" as ${qaResult}, but AI assessed it as ${aiOutcome}. This requires resolution.`;
    case 'DIFFERENCE':
      return `QA reviewer assessed "${criterion}" as ${qaResult}, AI assessed it as ${aiOutcome}. Partial disagreement.`;
    case 'HUMAN_ONLY_FINDING':
      return `Only the QA reviewer assessed "${criterion}" (${qaResult}). No AI finding available.`;
    case 'AI_ONLY_FINDING':
      return `Only the AI assessed "${criterion}" (${aiOutcome}). No QA answer available.`;
    default:
      return `Unable to compare assessments for "${criterion}".`;
  }
}

// POST: Generate a comparison between QA review and AI run for a case
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id: caseId } = await params;

    const caseRows = await sql`
      SELECT id, status FROM cases WHERE id = ${caseId} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }

    // Get the latest SUBMITTED QA review
    const reviews = await sql`
      SELECT id, scorecard_id FROM qa_reviews
      WHERE case_id = ${caseId} AND org_id = ${user.orgId} AND status = 'SUBMITTED'
      ORDER BY submitted_at DESC LIMIT 1
    `;
    if (reviews.length === 0) {
      return NextResponse.json({ error: 'No submitted QA review found. Submit a QA review first.' }, { status: 400 });
    }
    const qaReviewId = reviews[0].id as string;
    const scorecardId = reviews[0].scorecard_id as string;

    // Get the latest COMPLETED AI run
    const runs = await sql`
      SELECT id FROM ai_runs
      WHERE case_id = ${caseId} AND org_id = ${user.orgId} AND status = 'COMPLETED'
      ORDER BY completed_at DESC LIMIT 1
    `;
    if (runs.length === 0) {
      return NextResponse.json({ error: 'No completed AI assessment found. Run AI analysis first.' }, { status: 400 });
    }
    const aiRunId = runs[0].id as string;

    // Check for existing comparison with the same QA review + AI run
    const existing = await sql`
      SELECT id FROM assessment_comparisons
      WHERE qa_review_id = ${qaReviewId} AND ai_run_id = ${aiRunId} AND org_id = ${user.orgId}
    `;
    if (existing.length > 0) {
      await sql`DELETE FROM assessment_comparisons WHERE id = ${existing[0].id} AND org_id = ${user.orgId}`;
    }

    // Create the comparison record
    const compRows = await sql`
      INSERT INTO assessment_comparisons (org_id, case_id, qa_review_id, ai_run_id, status)
      VALUES (${user.orgId}, ${caseId}, ${qaReviewId}, ${aiRunId}, 'PENDING')
      RETURNING id
    `;
    const comparisonId = compRows[0].id as string;

    // Get all criteria for the scorecard
    const criteriaRows = await sql`
      SELECT id, criterion_name FROM qa_criteria
      WHERE scorecard_id = ${scorecardId}
      ORDER BY sort_order ASC
    `;

    // Get all QA answers for this review
    const qaAnswers = await sql`
      SELECT id, criterion_id, result FROM qa_answers
      WHERE qa_review_id = ${qaReviewId}
    `;
    const qaMap = new Map(qaAnswers.map((a) => [a.criterion_id as string, a]));

    // Get all AI findings for this run
    const aiFindings = await sql`
      SELECT id, criterion_id, outcome FROM ai_findings
      WHERE ai_run_id = ${aiRunId}
    `;
    const aiMap = new Map(aiFindings.map((f) => [f.criterion_id as string, f]));

    // Generate comparison items for each criterion
    let itemCount = 0;
    for (const crit of criteriaRows) {
      const critId = crit.id as string;
      const critName = crit.criterion_name as string;
      const qa = qaMap.get(critId);
      const ai = aiMap.get(critId);

      const qaResult = (qa?.result as string) ?? null;
      const aiOutcome = (ai?.outcome as string) ?? null;
      const outcome = computeOutcome(qaResult, aiOutcome);
      const explanation = explainOutcome(critName, qaResult, aiOutcome, outcome);

      await sql`
        INSERT INTO comparison_items (comparison_id, criterion_id, qa_answer_id, ai_finding_id, comparison_outcome, explanation)
        VALUES (${comparisonId}, ${critId}, ${qa?.id ?? null}, ${ai?.id ?? null}, ${outcome}, ${explanation})
      `;
      itemCount++;
    }

    // Mark comparison as completed
    await sql`
      UPDATE assessment_comparisons SET status = 'COMPLETED' WHERE id = ${comparisonId}
    `;

    return NextResponse.json({
      comparison_id: comparisonId,
      items_generated: itemCount,
      status: 'COMPLETED',
    });
  } catch (error) {
    console.error('Generate comparison error:', error);
    return NextResponse.json({ error: 'Failed to generate comparison' }, { status: 500 });
  }
}

// GET: Fetch the latest comparison for a case
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id: caseId } = await params;

    const caseRows = await sql`
      SELECT id FROM cases WHERE id = ${caseId} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }

    // Get the latest comparison
    const comparisons = await sql`
      SELECT id, qa_review_id, ai_run_id, status, created_at
      FROM assessment_comparisons
      WHERE case_id = ${caseId} AND org_id = ${user.orgId}
      ORDER BY created_at DESC LIMIT 1
    `;

    if (comparisons.length === 0) {
      return NextResponse.json({ comparison: null, items: [] });
    }

    const comparison = comparisons[0];

    // Get items with joined data
    const items = await sql`
      SELECT
        ci.id, ci.comparison_id, ci.criterion_id, ci.qa_answer_id, ci.ai_finding_id,
        ci.comparison_outcome, ci.explanation, ci.created_at,
        qc.criterion_name,
        qa.result as qa_result, qa.reviewer_comment as qa_comment,
        af.outcome as ai_outcome, af.explanation as ai_explanation, af.confidence as ai_confidence,
        fr.id as resolution_id, fr.resolution, fr.explanation as resolution_explanation,
        fr.resolved_by, fr.resolved_at
      FROM comparison_items ci
      JOIN qa_criteria qc ON qc.id = ci.criterion_id
      LEFT JOIN qa_answers qa ON qa.id = ci.qa_answer_id
      LEFT JOIN ai_findings af ON af.id = ci.ai_finding_id
      LEFT JOIN finding_resolutions fr ON fr.comparison_item_id = ci.id
      WHERE ci.comparison_id = ${comparison.id}
      ORDER BY qc.sort_order ASC
    `;

    const formattedItems = items.map((i) => ({
      id: i.id,
      comparison_id: i.comparison_id,
      criterion_id: i.criterion_id,
      qa_answer_id: i.qa_answer_id,
      ai_finding_id: i.ai_finding_id,
      comparison_outcome: i.comparison_outcome,
      explanation: i.explanation,
      created_at: i.created_at,
      criterion_name: i.criterion_name,
      qa_result: i.qa_result,
      qa_comment: i.qa_comment,
      ai_outcome: i.ai_outcome,
      ai_explanation: i.ai_explanation,
      ai_confidence: i.ai_confidence,
      resolution: i.resolution_id ? {
        id: i.resolution_id,
        comparison_item_id: i.id,
        resolution: i.resolution,
        explanation: i.resolution_explanation,
        resolved_by: i.resolved_by,
        resolved_at: i.resolved_at,
      } : null,
    }));

    // Summary stats
    const summary = {
      total: formattedItems.length,
      agreements: formattedItems.filter((i) => i.comparison_outcome === 'AGREEMENT').length,
      contradictions: formattedItems.filter((i) => i.comparison_outcome === 'CONTRADICTION').length,
      differences: formattedItems.filter((i) => i.comparison_outcome === 'DIFFERENCE').length,
      human_only: formattedItems.filter((i) => i.comparison_outcome === 'HUMAN_ONLY_FINDING').length,
      ai_only: formattedItems.filter((i) => i.comparison_outcome === 'AI_ONLY_FINDING').length,
      inconclusive: formattedItems.filter((i) => i.comparison_outcome === 'INCONCLUSIVE').length,
      resolved: formattedItems.filter((i) => i.resolution !== null).length,
    };

    return NextResponse.json({ comparison, items: formattedItems, summary });
  } catch (error) {
    console.error('Get comparison error:', error);
    return NextResponse.json({ error: 'Failed to load comparison' }, { status: 500 });
  }
}
