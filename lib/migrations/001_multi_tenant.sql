-- Migration 001: Multi-Tenant Foundation
-- Safe, additive-only migration. Run in order. Each section is idempotent.
--
-- STEP 1A: Create new tables
-- STEP 1B: Add nullable columns to existing tables
-- STEP 1C: Backfill existing data (DO block — safe per-user iteration)
-- STEP 1D: Add NOT NULL constraints and indexes
--
-- Run STEP 1A + 1B first, then 1C, verify with the CHECK queries, then 1D.

------------------------------------------------------------------------
-- STEP 1A: New tables
------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'analyst' CHECK (role IN ('owner', 'admin', 'analyst', 'reviewer')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, org_id)
);

------------------------------------------------------------------------
-- STEP 1B: Add nullable columns to existing tables
------------------------------------------------------------------------

ALTER TABLE policies
  ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE cases
  ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE cases
  ADD COLUMN IF NOT EXISTS analyst_decision TEXT;

ALTER TABLE analyses
  ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES organizations(id) ON DELETE CASCADE;

------------------------------------------------------------------------
-- STEP 1C: Backfill existing data
--
-- Uses a PL/pgSQL DO block to iterate each user individually.
-- This avoids fragile slug-based JOINs and guarantees each user
-- gets exactly one org with a correct membership.
------------------------------------------------------------------------

DO $$
DECLARE
  u RECORD;
  new_org_id UUID;
  base_slug TEXT;
  final_slug TEXT;
BEGIN
  FOR u IN
    SELECT id, name, email
    FROM users
    WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id)
  LOOP
    -- Sanitize slug: lowercase email prefix, replace non-alphanumeric with hyphens
    base_slug := regexp_replace(lower(split_part(u.email, '@', 1)), '[^a-z0-9-]', '-', 'g');

    -- Deduplicate slug if it already exists
    final_slug := base_slug;
    IF EXISTS (SELECT 1 FROM organizations WHERE slug = final_slug) THEN
      final_slug := base_slug || '-' || left(u.id::text, 8);
    END IF;

    -- Create the personal organization
    INSERT INTO organizations (name, slug)
    VALUES (u.name, final_slug)
    RETURNING id INTO new_org_id;

    -- Create the owner membership
    INSERT INTO memberships (user_id, org_id, role)
    VALUES (u.id, new_org_id, 'owner');

    -- Backfill org_id on all of this user's existing records
    UPDATE policies  SET org_id = new_org_id WHERE user_id = u.id AND org_id IS NULL;
    UPDATE cases     SET org_id = new_org_id WHERE user_id = u.id AND org_id IS NULL;
    UPDATE analyses  SET org_id = new_org_id WHERE user_id = u.id AND org_id IS NULL;
  END LOOP;
END $$;

-- Preserve analyst decisions before any future AI overwrites.
-- Only copy decisions that look like analyst vocabulary, not AI verdicts.
UPDATE cases
SET analyst_decision = decision
WHERE analyst_decision IS NULL
  AND decision IN ('Approve', 'Reject', 'Escalate');

------------------------------------------------------------------------
-- VERIFICATION: Run these before proceeding to STEP 1D.
-- All must return 0.
------------------------------------------------------------------------

-- SELECT COUNT(*) FROM policies  WHERE org_id IS NULL;
-- SELECT COUNT(*) FROM cases     WHERE org_id IS NULL;
-- SELECT COUNT(*) FROM analyses  WHERE org_id IS NULL;
-- SELECT COUNT(*) FROM users u WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id);

------------------------------------------------------------------------
-- STEP 1D: Enforce NOT NULL + add indexes
-- Only run AFTER verification queries above all return 0.
------------------------------------------------------------------------

ALTER TABLE policies  ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE cases     ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE analyses  ALTER COLUMN org_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_policies_org_active ON policies(org_id, is_active);
CREATE INDEX IF NOT EXISTS idx_policies_org_user   ON policies(org_id, user_id);
CREATE INDEX IF NOT EXISTS idx_cases_org           ON cases(org_id);
CREATE INDEX IF NOT EXISTS idx_cases_org_user      ON cases(org_id, user_id);
CREATE INDEX IF NOT EXISTS idx_analyses_org_case   ON analyses(org_id, case_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user    ON memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_org     ON memberships(org_id);
