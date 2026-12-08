import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const orgId = user.orgId;

    // Run all aggregate queries in parallel
    const [
      completedCases,
      avgQaScore,
      comparisonStats,
      topFailedCriteria,
      topAiFindings,
      unresolvedContradictions,
    ] = await Promise.all([
      // Total cases reviewed (COMPLETED)
      sql`SELECT COUNT(*) as count FROM cases WHERE org_id = ${orgId} AND status = 'COMPLETED'`,

      // Average human QA score across submitted reviews
      sql`SELECT ROUND(AVG(overall_score)::numeric, 1) as avg_score
          FROM qa_reviews WHERE org_id = ${orgId} AND status = 'SUBMITTED' AND overall_score IS NOT NULL`,

      // Comparison outcome aggregates
      sql`SELECT
            COUNT(DISTINCT ac.id) as total_comparisons,
            COUNT(ci.id) as total_items,
            COUNT(ci.id) FILTER (WHERE ci.comparison_outcome = 'AGREEMENT') as agreements,
            COUNT(ci.id) FILTER (WHERE ci.comparison_outcome = 'CONTRADICTION') as contradictions,
            COUNT(ci.id) FILTER (WHERE ci.comparison_outcome = 'DIFFERENCE') as differences,
            COUNT(ci.id) FILTER (WHERE ci.comparison_outcome = 'AI_ONLY_FINDING') as ai_only,
            COUNT(ci.id) FILTER (WHERE ci.comparison_outcome = 'HUMAN_ONLY_FINDING') as human_only,
            COUNT(fr.id) as resolved
          FROM assessment_comparisons ac
          JOIN comparison_items ci ON ci.comparison_id = ac.id
          LEFT JOIN finding_resolutions fr ON fr.comparison_item_id = ci.id
          WHERE ac.org_id = ${orgId}`,

      // Top 5 most frequently failed criteria (from QA answers)
      sql`SELECT qc.criterion_name, COUNT(*) as fail_count
          FROM qa_answers qa
          JOIN qa_reviews qr ON qr.id = qa.qa_review_id
          JOIN qa_criteria qc ON qc.id = qa.criterion_id
          WHERE qr.org_id = ${orgId} AND qr.status = 'SUBMITTED' AND qa.result = 'FAIL'
          GROUP BY qc.criterion_name
          ORDER BY fail_count DESC
          LIMIT 5`,

      // Top 5 most common AI finding outcomes by criterion
      sql`SELECT qc.criterion_name, af.outcome, COUNT(*) as finding_count
          FROM ai_findings af
          JOIN ai_runs ar ON ar.id = af.ai_run_id
          JOIN qa_criteria qc ON qc.id = af.criterion_id
          WHERE ar.org_id = ${orgId} AND ar.status = 'COMPLETED' AND af.outcome IN ('FAIL', 'PARTIAL')
          GROUP BY qc.criterion_name, af.outcome
          ORDER BY finding_count DESC
          LIMIT 5`,

      // Recent cases with unresolved contradictions (one row per case, latest comparison date)
      sql`SELECT c.id as case_id, c.case_reference, c.status,
            MAX(ac.created_at) as comparison_date,
            COUNT(ci.id) FILTER (WHERE fr.id IS NULL) as unresolved_count
          FROM assessment_comparisons ac
          JOIN cases c ON c.id = ac.case_id
          JOIN comparison_items ci ON ci.comparison_id = ac.id
          LEFT JOIN finding_resolutions fr ON fr.comparison_item_id = ci.id
          WHERE ac.org_id = ${orgId} AND ci.comparison_outcome = 'CONTRADICTION'
          GROUP BY c.id, c.case_reference, c.status
          HAVING COUNT(ci.id) FILTER (WHERE fr.id IS NULL) > 0
          ORDER BY comparison_date DESC
          LIMIT 10`,
    ]);

    const totalItems = Number(comparisonStats[0]?.total_items ?? 0);
    const agreements = Number(comparisonStats[0]?.agreements ?? 0);
    const agreementRate = totalItems > 0 ? Math.round((agreements / totalItems) * 100) : 0;

    return NextResponse.json({
      cases_reviewed: Number(completedCases[0]?.count ?? 0),
      avg_qa_score: Number(avgQaScore[0]?.avg_score ?? 0),
      agreement_rate: agreementRate,
      total_comparisons: Number(comparisonStats[0]?.total_comparisons ?? 0),
      contradictions: Number(comparisonStats[0]?.contradictions ?? 0),
      differences: Number(comparisonStats[0]?.differences ?? 0),
      ai_only_findings: Number(comparisonStats[0]?.ai_only ?? 0),
      human_only_findings: Number(comparisonStats[0]?.human_only ?? 0),
      resolved_count: Number(comparisonStats[0]?.resolved ?? 0),
      top_failed_criteria: topFailedCriteria.map((r) => ({
        criterion_name: r.criterion_name,
        fail_count: Number(r.fail_count),
      })),
      top_ai_findings: topAiFindings.map((r) => ({
        criterion_name: r.criterion_name,
        outcome: r.outcome,
        finding_count: Number(r.finding_count),
      })),
      unresolved_contradictions: unresolvedContradictions.map((r) => ({
        case_id: r.case_id,
        case_reference: r.case_reference,
        status: r.status,
        comparison_date: r.comparison_date,
        unresolved_count: Number(r.unresolved_count),
      })),
    });
  } catch (error) {
    console.error('Insights error:', error);
    return NextResponse.json({ error: 'Failed to load insights' }, { status: 500 });
  }
}
