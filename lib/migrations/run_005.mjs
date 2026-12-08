/**
 * Migration 005: Human-AI Comparison Engine
 *
 * Usage:
 *   node --env-file=.env.local lib/migrations/run_005.mjs
 *
 * Adds:
 * - assessment_comparisons table (links a QA review to an AI run for comparison)
 * - comparison_items table (per-criterion comparison results)
 * - finding_resolutions table (human resolution of discrepancies)
 */

import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) {
  console.error('❌ DATABASE_URL is not set. Run with: node --env-file=.env.local lib/migrations/run_005.mjs');
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

async function step1() {
  console.log('\n── STEP 1: Create assessment_comparisons table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS assessment_comparisons (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      qa_review_id UUID NOT NULL REFERENCES qa_reviews(id) ON DELETE CASCADE,
      ai_run_id UUID NOT NULL REFERENCES ai_runs(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED')),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ assessment_comparisons');

  await sql`CREATE INDEX IF NOT EXISTS idx_comparisons_case ON assessment_comparisons(case_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_comparisons_org ON assessment_comparisons(org_id)`;
  console.log('  ✓ indexes');
}

async function step2() {
  console.log('\n── STEP 2: Create comparison_items table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS comparison_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      comparison_id UUID NOT NULL REFERENCES assessment_comparisons(id) ON DELETE CASCADE,
      criterion_id UUID NOT NULL REFERENCES qa_criteria(id) ON DELETE CASCADE,
      qa_answer_id UUID REFERENCES qa_answers(id) ON DELETE SET NULL,
      ai_finding_id UUID REFERENCES ai_findings(id) ON DELETE SET NULL,
      comparison_outcome TEXT NOT NULL CHECK (comparison_outcome IN (
        'AGREEMENT', 'CONTRADICTION', 'HUMAN_ONLY_FINDING', 'AI_ONLY_FINDING', 'DIFFERENCE', 'INCONCLUSIVE'
      )),
      explanation TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ comparison_items');

  await sql`CREATE INDEX IF NOT EXISTS idx_comparison_items_comparison ON comparison_items(comparison_id)`;
  console.log('  ✓ index');
}

async function step3() {
  console.log('\n── STEP 3: Create finding_resolutions table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS finding_resolutions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      comparison_item_id UUID NOT NULL REFERENCES comparison_items(id) ON DELETE CASCADE,
      resolution TEXT NOT NULL CHECK (resolution IN (
        'AGREE_WITH_AI', 'DISAGREE_WITH_AI', 'PARTIALLY_AGREE', 'INSUFFICIENT_EVIDENCE'
      )),
      explanation TEXT,
      resolved_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      resolved_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ finding_resolutions');

  await sql`CREATE INDEX IF NOT EXISTS idx_resolutions_item ON finding_resolutions(comparison_item_id)`;
  console.log('  ✓ index');
}

async function main() {
  console.log('🔄 Migration 005: Human-AI Comparison Engine\n');

  try {
    await step1();
    await step2();
    await step3();
    console.log('\n🚀 Migration 005 complete!\n');
  } catch (err) {
    console.error('\n❌ Migration failed:', err.message || err);
    process.exit(1);
  }
}

main();
