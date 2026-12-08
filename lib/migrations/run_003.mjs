/**
 * Migration 003: QA Workspace & Scorecards
 *
 * Usage:
 *   node --env-file=.env.local lib/migrations/run_003.mjs
 *
 * Adds:
 * - qa_scorecards table (reusable review templates)
 * - qa_criteria table (individual criteria within a scorecard)
 * - qa_reviews table (a reviewer's assessment of a case)
 * - qa_answers table (per-criterion results within a review)
 * - Seeds a default "Standard AML Scorecard" with 5 criteria
 */

import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) {
  console.error('❌ DATABASE_URL is not set. Run with: node --env-file=.env.local lib/migrations/run_003.mjs');
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

async function step1() {
  console.log('\n── STEP 1: Create qa_scorecards table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS qa_scorecards (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      review_type TEXT NOT NULL DEFAULT 'standard',
      description TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ qa_scorecards');

  await sql`CREATE INDEX IF NOT EXISTS idx_qa_scorecards_org ON qa_scorecards(org_id)`;
  console.log('  ✓ index');
}

async function step2() {
  console.log('\n── STEP 2: Create qa_criteria table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS qa_criteria (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      scorecard_id UUID NOT NULL REFERENCES qa_scorecards(id) ON DELETE CASCADE,
      criterion_name TEXT NOT NULL,
      description TEXT,
      weight NUMERIC NOT NULL DEFAULT 1,
      is_mandatory BOOLEAN NOT NULL DEFAULT false,
      sort_order INTEGER NOT NULL DEFAULT 0
    )
  `;
  console.log('  ✓ qa_criteria');

  await sql`CREATE INDEX IF NOT EXISTS idx_qa_criteria_scorecard ON qa_criteria(scorecard_id)`;
  console.log('  ✓ index');
}

async function step3() {
  console.log('\n── STEP 3: Create qa_reviews table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS qa_reviews (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      reviewer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scorecard_id UUID NOT NULL REFERENCES qa_scorecards(id) ON DELETE CASCADE,
      overall_score NUMERIC,
      final_outcome TEXT,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      submitted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ qa_reviews');

  await sql`CREATE INDEX IF NOT EXISTS idx_qa_reviews_org ON qa_reviews(org_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_qa_reviews_case ON qa_reviews(case_id)`;
  console.log('  ✓ indexes');
}

async function step4() {
  console.log('\n── STEP 4: Create qa_answers table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS qa_answers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      qa_review_id UUID NOT NULL REFERENCES qa_reviews(id) ON DELETE CASCADE,
      criterion_id UUID NOT NULL REFERENCES qa_criteria(id) ON DELETE CASCADE,
      result TEXT CHECK (result IN ('PASS', 'FAIL', 'PARTIAL', 'NA')),
      reviewer_comment TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ qa_answers');

  await sql`CREATE INDEX IF NOT EXISTS idx_qa_answers_review ON qa_answers(qa_review_id)`;
  console.log('  ✓ index');
}

async function step5() {
  console.log('\n── STEP 5: Seed default AML scorecard ──');

  // Check if a default scorecard already exists (idempotent)
  const existing = await sql`
    SELECT id FROM qa_scorecards WHERE name = 'Standard AML Scorecard' AND org_id IS NOT NULL LIMIT 1
  `;
  if (existing.length > 0) {
    console.log('  ⏭ Default scorecard already exists — skipping seed.');
    return;
  }

  // Seed one scorecard per existing org
  const orgs = await sql`SELECT id FROM organizations`;
  if (orgs.length === 0) {
    console.log('  ⏭ No organizations found — skipping seed.');
    return;
  }

  for (const org of orgs) {
    const scRows = await sql`
      INSERT INTO qa_scorecards (org_id, name, review_type, description)
      VALUES (${org.id}, 'Standard AML Scorecard', 'aml', 'Default QA scorecard for Anti-Money Laundering case reviews')
      RETURNING id
    `;
    const scorecardId = scRows[0].id;

    const criteria = [
      { name: 'Customer Due Diligence', desc: 'Were all CDD requirements met, including identity verification and risk profiling?', weight: 2, mandatory: true, order: 1 },
      { name: 'Transaction Monitoring', desc: 'Were suspicious transactions correctly identified and documented?', weight: 2, mandatory: true, order: 2 },
      { name: 'SAR Filing Assessment', desc: 'Was the decision to file or not file a SAR appropriate and well-documented?', weight: 3, mandatory: true, order: 3 },
      { name: 'Evidence Completeness', desc: 'Is the supporting evidence sufficient and properly referenced?', weight: 1, mandatory: false, order: 4 },
      { name: 'Policy Adherence', desc: 'Does the case handling comply with internal AML policies and regulatory requirements?', weight: 2, mandatory: true, order: 5 },
    ];

    for (const c of criteria) {
      await sql`
        INSERT INTO qa_criteria (scorecard_id, criterion_name, description, weight, is_mandatory, sort_order)
        VALUES (${scorecardId}, ${c.name}, ${c.desc}, ${c.weight}, ${c.mandatory}, ${c.order})
      `;
    }

    console.log(`  ✓ Seeded scorecard for org ${org.id}`);
  }
}

async function main() {
  console.log('🔄 Migration 003: QA Workspace & Scorecards\n');

  try {
    await step1();
    await step2();
    await step3();
    await step4();
    await step5();
    console.log('\n🚀 Migration 003 complete!\n');
  } catch (err) {
    console.error('\n❌ Migration failed:', err.message || err);
    process.exit(1);
  }
}

main();
