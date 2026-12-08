/**
 * Migration 001: Multi-Tenant Foundation
 *
 * Usage:
 *   node --env-file=.env.local lib/migrations/run_001.mjs
 *
 * Runs in 4 steps with verification between backfill and constraint enforcement.
 * Safe to re-run: all CREATE/ALTER statements use IF NOT EXISTS / IF EXISTS.
 */

import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) {
  console.error('❌ DATABASE_URL is not set. Run with: node --env-file=.env.local lib/migrations/run_001.mjs');
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

async function step1a() {
  console.log('\n── STEP 1A: Create new tables ──');

  await sql`
    CREATE TABLE IF NOT EXISTS organizations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      plan TEXT NOT NULL DEFAULT 'free',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  console.log('  ✓ organizations');

  await sql`
    CREATE TABLE IF NOT EXISTS memberships (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'analyst' CHECK (role IN ('owner', 'admin', 'analyst', 'reviewer')),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (user_id, org_id)
    )
  `;
  console.log('  ✓ memberships');
}

async function step1b() {
  console.log('\n── STEP 1B: Add nullable columns ──');

  await sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES organizations(id) ON DELETE CASCADE`;
  console.log('  ✓ policies.org_id');

  await sql`ALTER TABLE cases ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES organizations(id) ON DELETE CASCADE`;
  console.log('  ✓ cases.org_id');

  await sql`ALTER TABLE cases ADD COLUMN IF NOT EXISTS analyst_decision TEXT`;
  console.log('  ✓ cases.analyst_decision');

  await sql`ALTER TABLE analyses ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES organizations(id) ON DELETE CASCADE`;
  console.log('  ✓ analyses.org_id');
}

async function step1c() {
  console.log('\n── STEP 1C: Backfill existing data ──');

  // Find users without a membership (not yet migrated)
  const unmigrated = await sql`
    SELECT u.id, u.name, u.email
    FROM users u
    WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
  `;

  if (unmigrated.length === 0) {
    console.log('  ⏭ No unmigrated users found — skipping backfill.');
  } else {
    console.log(`  Found ${unmigrated.length} user(s) to migrate.`);

    for (const u of unmigrated) {
      // Sanitize slug: lowercase email prefix, replace non-alphanumeric with hyphens
      let slug = u.email.split('@')[0].toLowerCase().replace(/[^a-z0-9-]/g, '-');

      // Deduplicate slug
      const conflicts = await sql`SELECT id FROM organizations WHERE slug = ${slug}`;
      if (conflicts.length > 0) {
        slug = `${slug}-${String(u.id).slice(0, 8)}`;
      }

      // Create personal org
      const orgRows = await sql`
        INSERT INTO organizations (name, slug)
        VALUES (${u.name}, ${slug})
        RETURNING id
      `;
      const orgId = orgRows[0].id;

      // Create owner membership
      await sql`
        INSERT INTO memberships (user_id, org_id, role)
        VALUES (${u.id}, ${orgId}, ${'owner'})
      `;

      // Backfill org_id on all of this user's records
      await Promise.all([
        sql`UPDATE policies  SET org_id = ${orgId} WHERE user_id = ${u.id} AND org_id IS NULL`,
        sql`UPDATE cases     SET org_id = ${orgId} WHERE user_id = ${u.id} AND org_id IS NULL`,
        sql`UPDATE analyses  SET org_id = ${orgId} WHERE user_id = ${u.id} AND org_id IS NULL`,
      ]);

      // Report actual counts (UPDATE without RETURNING gives no row count in Neon HTTP driver)
      const [pn, cn, an] = await Promise.all([
        sql`SELECT COUNT(*)::int AS n FROM policies  WHERE org_id = ${orgId}`,
        sql`SELECT COUNT(*)::int AS n FROM cases     WHERE org_id = ${orgId}`,
        sql`SELECT COUNT(*)::int AS n FROM analyses  WHERE org_id = ${orgId}`,
      ]);

      console.log(`  ✓ ${u.email} → org "${slug}" (policies: ${pn[0].n}, cases: ${cn[0].n}, analyses: ${an[0].n})`);
    }
  }

  // Preserve analyst decisions
  const updated = await sql`
    UPDATE cases
    SET analyst_decision = decision
    WHERE analyst_decision IS NULL
      AND decision IN ('Approve', 'Reject', 'Escalate')
  `;
  console.log(`  ✓ Preserved ${updated.length ?? 0} analyst decision(s)`);
}

async function verify() {
  console.log('\n── VERIFICATION ──');

  const pNull = await sql`SELECT COUNT(*)::int AS count FROM policies  WHERE org_id IS NULL`;
  const cNull = await sql`SELECT COUNT(*)::int AS count FROM cases     WHERE org_id IS NULL`;
  const aNull = await sql`SELECT COUNT(*)::int AS count FROM analyses  WHERE org_id IS NULL`;
  const uOrphan = await sql`
    SELECT COUNT(*)::int AS count FROM users u
    WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
  `;

  const counts = {
    'policies with NULL org_id': pNull[0].count,
    'cases with NULL org_id': cNull[0].count,
    'analyses with NULL org_id': aNull[0].count,
    'users without membership': uOrphan[0].count,
  };

  let allZero = true;
  for (const [label, count] of Object.entries(counts)) {
    const icon = count === 0 ? '✓' : '✗';
    console.log(`  ${icon} ${label}: ${count}`);
    if (count !== 0) allZero = false;
  }

  if (!allZero) {
    console.error('\n❌ Verification FAILED — orphaned records exist. Do NOT run Step 1D.');
    process.exit(1);
  }

  console.log('\n  ✅ All counts are 0. Safe to proceed.');
}

async function step1d() {
  console.log('\n── STEP 1D: Enforce NOT NULL + indexes ──');

  await sql`ALTER TABLE policies  ALTER COLUMN org_id SET NOT NULL`;
  await sql`ALTER TABLE cases     ALTER COLUMN org_id SET NOT NULL`;
  await sql`ALTER TABLE analyses  ALTER COLUMN org_id SET NOT NULL`;
  console.log('  ✓ NOT NULL constraints set');

  await sql`CREATE INDEX IF NOT EXISTS idx_policies_org_active ON policies(org_id, is_active)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_policies_org_user   ON policies(org_id, user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_cases_org           ON cases(org_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_cases_org_user      ON cases(org_id, user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_analyses_org_case   ON analyses(org_id, case_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_memberships_user    ON memberships(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_memberships_org     ON memberships(org_id)`;
  console.log('  ✓ Indexes created');
}

async function main() {
  console.log('🔄 Migration 001: Multi-Tenant Foundation\n');

  try {
    await step1a();
    await step1b();
    await step1c();
    await verify();
    await step1d();
    console.log('\n🚀 Migration 001 complete!\n');
  } catch (err) {
    console.error('\n❌ Migration failed:', err.message || err);
    process.exit(1);
  }
}

main();
