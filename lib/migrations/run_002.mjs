/**
 * Migration 002: Case & Evidence Management
 *
 * Usage:
 *   node --env-file=.env.local lib/migrations/run_002.mjs
 *
 * Adds:
 * - case_evidence table (PDF uploads linked to cases)
 * - New columns on cases: investigation_narrative, risk_assessment, decision_rationale, status
 */

import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) {
  console.error('❌ DATABASE_URL is not set. Run with: node --env-file=.env.local lib/migrations/run_002.mjs');
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

async function step1() {
  console.log('\n── STEP 1: Add columns to cases ──');

  await sql`ALTER TABLE cases ADD COLUMN IF NOT EXISTS investigation_narrative TEXT`;
  console.log('  ✓ cases.investigation_narrative');

  await sql`ALTER TABLE cases ADD COLUMN IF NOT EXISTS risk_assessment TEXT`;
  console.log('  ✓ cases.risk_assessment');

  await sql`ALTER TABLE cases ADD COLUMN IF NOT EXISTS decision_rationale TEXT`;
  console.log('  ✓ cases.decision_rationale');

  await sql`ALTER TABLE cases ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'DRAFT'`;
  console.log('  ✓ cases.status');
}

async function step2() {
  console.log('\n── STEP 2: Create case_evidence table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS case_evidence (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      file_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      extracted_text TEXT,
      uploaded_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ case_evidence table');

  await sql`CREATE INDEX IF NOT EXISTS idx_case_evidence_case ON case_evidence(case_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_case_evidence_org ON case_evidence(org_id)`;
  console.log('  ✓ indexes');
}

async function step3() {
  console.log('\n── STEP 3: Backfill status on existing cases ──');

  // Existing cases that have been analyzed get COMPLETED status.
  // Cases with a decision but no analysis stay SUBMITTED.
  // Everything else stays DRAFT (the column default).
  const [completed, submitted] = await Promise.all([
    sql`
      UPDATE cases SET status = 'COMPLETED'
      WHERE status = 'DRAFT'
        AND id IN (SELECT DISTINCT case_id FROM analyses)
    `,
    sql`
      UPDATE cases SET status = 'SUBMITTED'
      WHERE status = 'DRAFT'
        AND decision IS NOT NULL
        AND id NOT IN (SELECT DISTINCT case_id FROM analyses)
    `,
  ]);

  // Count results
  const counts = await sql`
    SELECT status, COUNT(*)::int AS n FROM cases GROUP BY status ORDER BY status
  `;
  for (const row of counts) {
    console.log(`  ${row.status}: ${row.n} case(s)`);
  }
}

async function main() {
  console.log('🔄 Migration 002: Case & Evidence Management\n');

  try {
    await step1();
    await step2();
    await step3();
    console.log('\n🚀 Migration 002 complete!\n');
  } catch (err) {
    console.error('\n❌ Migration failed:', err.message || err);
    process.exit(1);
  }
}

main();
