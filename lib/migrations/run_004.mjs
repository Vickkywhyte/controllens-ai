/**
 * Migration 004: Independent AI Assessment
 *
 * Usage:
 *   node --env-file=.env.local lib/migrations/run_004.mjs
 *
 * Adds:
 * - ai_runs table (tracks each AI assessment execution)
 * - ai_findings table (per-criterion AI outcomes, linked to qa_criteria)
 */

import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) {
  console.error('❌ DATABASE_URL is not set. Run with: node --env-file=.env.local lib/migrations/run_004.mjs');
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

async function step1() {
  console.log('\n── STEP 1: Create ai_runs table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS ai_runs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      model TEXT NOT NULL,
      prompt_version TEXT NOT NULL DEFAULT 'v1',
      status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED')),
      token_usage INTEGER,
      processing_time_ms INTEGER,
      error_message TEXT,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ ai_runs');

  await sql`CREATE INDEX IF NOT EXISTS idx_ai_runs_org ON ai_runs(org_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_ai_runs_case ON ai_runs(case_id)`;
  console.log('  ✓ indexes');
}

async function step2() {
  console.log('\n── STEP 2: Create ai_findings table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS ai_findings (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      ai_run_id UUID NOT NULL REFERENCES ai_runs(id) ON DELETE CASCADE,
      criterion_id UUID NOT NULL REFERENCES qa_criteria(id) ON DELETE CASCADE,
      outcome TEXT NOT NULL CHECK (outcome IN ('PASS', 'FAIL', 'PARTIAL', 'NA')),
      explanation TEXT,
      policy_reference TEXT,
      evidence_reference TEXT,
      confidence INTEGER CHECK (confidence >= 0 AND confidence <= 100),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ ai_findings');

  await sql`CREATE INDEX IF NOT EXISTS idx_ai_findings_run ON ai_findings(ai_run_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_ai_findings_criterion ON ai_findings(criterion_id)`;
  console.log('  ✓ indexes');
}

async function main() {
  console.log('🔄 Migration 004: Independent AI Assessment\n');

  try {
    await step1();
    await step2();
    console.log('\n🚀 Migration 004 complete!\n');
  } catch (err) {
    console.error('\n❌ Migration failed:', err.message || err);
    process.exit(1);
  }
}

main();
