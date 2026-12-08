/**
 * Migration 006: Remediation Actions & Production Hardening
 *
 * Usage:
 *   node --env-file=.env.local lib/migrations/run_006.mjs
 *
 * Adds:
 * - remediation_actions table (tracks follow-up actions from comparison findings)
 */

import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) {
  console.error('❌ DATABASE_URL is not set. Run with: node --env-file=.env.local lib/migrations/run_006.mjs');
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

async function step1() {
  console.log('\n── STEP 1: Create remediation_actions table ──');

  await sql`
    CREATE TABLE IF NOT EXISTS remediation_actions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      comparison_item_id UUID REFERENCES comparison_items(id) ON DELETE SET NULL,
      description TEXT NOT NULL,
      root_cause TEXT,
      assigned_to UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      due_date TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN (
        'OPEN', 'IN_PROGRESS', 'PENDING_VALIDATION', 'COMPLETED', 'OVERDUE'
      )),
      validation_notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      closed_at TIMESTAMPTZ
    )
  `;
  console.log('  ✓ remediation_actions');

  await sql`CREATE INDEX IF NOT EXISTS idx_remediation_org ON remediation_actions(org_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_remediation_case ON remediation_actions(case_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_remediation_assigned ON remediation_actions(assigned_to)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_remediation_status ON remediation_actions(org_id, status)`;
  console.log('  ✓ indexes');
}

async function main() {
  console.log('🔄 Migration 006: Remediation Actions\n');

  try {
    await step1();
    console.log('\n🚀 Migration 006 complete!\n');
  } catch (err) {
    console.error('\n❌ Migration failed:', err.message || err);
    process.exit(1);
  }
}

main();
