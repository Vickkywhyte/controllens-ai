-- ControlLens database schema (multi-tenant)
-- Target state after migration 001_multi_tenant.sql
--
-- To reset from scratch, drop tables in reverse dependency order:
--
--   DROP TABLE IF EXISTS analyses CASCADE;
--   DROP TABLE IF EXISTS cases CASCADE;
--   DROP TABLE IF EXISTS policies CASCADE;
--   DROP TABLE IF EXISTS memberships CASCADE;
--   DROP TABLE IF EXISTS organizations CASCADE;
--   DROP TABLE IF EXISTS users CASCADE;

CREATE EXTENSION IF NOT EXISTS vector;

------------------------------------------------------------------------
-- Identity & tenancy
------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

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
-- Domain tables — all scoped by org_id
------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  filename TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_reference TEXT NOT NULL,
  analyst_name TEXT,
  analyst_decision TEXT,
  decision TEXT,
  evidence TEXT NOT NULL,
  policy_category TEXT,
  investigation_narrative TEXT,
  risk_assessment TEXT,
  decision_rationale TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  embedding vector(384),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS case_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  extracted_text TEXT,
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  result JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

------------------------------------------------------------------------
-- QA Workspace
------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS qa_scorecards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  review_type TEXT NOT NULL DEFAULT 'standard',
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qa_criteria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scorecard_id UUID NOT NULL REFERENCES qa_scorecards(id) ON DELETE CASCADE,
  criterion_name TEXT NOT NULL,
  description TEXT,
  weight NUMERIC NOT NULL DEFAULT 1,
  is_mandatory BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0
);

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
);

CREATE TABLE IF NOT EXISTS qa_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  qa_review_id UUID NOT NULL REFERENCES qa_reviews(id) ON DELETE CASCADE,
  criterion_id UUID NOT NULL REFERENCES qa_criteria(id) ON DELETE CASCADE,
  result TEXT CHECK (result IN ('PASS', 'FAIL', 'PARTIAL', 'NA')),
  reviewer_comment TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

------------------------------------------------------------------------
-- Independent AI Assessment
------------------------------------------------------------------------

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
);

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
);

------------------------------------------------------------------------
-- Human-AI Comparison Engine
------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS assessment_comparisons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  qa_review_id UUID NOT NULL REFERENCES qa_reviews(id) ON DELETE CASCADE,
  ai_run_id UUID NOT NULL REFERENCES ai_runs(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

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
);

CREATE TABLE IF NOT EXISTS finding_resolutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comparison_item_id UUID NOT NULL REFERENCES comparison_items(id) ON DELETE CASCADE,
  resolution TEXT NOT NULL CHECK (resolution IN (
    'AGREE_WITH_AI', 'DISAGREE_WITH_AI', 'PARTIALLY_AGREE', 'INSUFFICIENT_EVIDENCE'
  )),
  explanation TEXT,
  resolved_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resolved_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (comparison_item_id)
);

------------------------------------------------------------------------
-- Remediation Actions
------------------------------------------------------------------------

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
);

------------------------------------------------------------------------
-- Indexes
------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_policies_org_active ON policies(org_id, is_active);
CREATE INDEX IF NOT EXISTS idx_policies_org_user   ON policies(org_id, user_id);
CREATE INDEX IF NOT EXISTS idx_cases_org           ON cases(org_id);
CREATE INDEX IF NOT EXISTS idx_cases_org_user      ON cases(org_id, user_id);
CREATE INDEX IF NOT EXISTS idx_analyses_org_case   ON analyses(org_id, case_id);
CREATE INDEX IF NOT EXISTS idx_case_evidence_case  ON case_evidence(case_id);
CREATE INDEX IF NOT EXISTS idx_case_evidence_org   ON case_evidence(org_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user    ON memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_org     ON memberships(org_id);
CREATE INDEX IF NOT EXISTS idx_qa_scorecards_org   ON qa_scorecards(org_id);
CREATE INDEX IF NOT EXISTS idx_qa_criteria_scorecard ON qa_criteria(scorecard_id);
CREATE INDEX IF NOT EXISTS idx_qa_reviews_org      ON qa_reviews(org_id);
CREATE INDEX IF NOT EXISTS idx_qa_reviews_case     ON qa_reviews(case_id);
CREATE INDEX IF NOT EXISTS idx_qa_answers_review   ON qa_answers(qa_review_id);
CREATE INDEX IF NOT EXISTS idx_ai_runs_org         ON ai_runs(org_id);
CREATE INDEX IF NOT EXISTS idx_ai_runs_case        ON ai_runs(case_id);
CREATE INDEX IF NOT EXISTS idx_ai_findings_run     ON ai_findings(ai_run_id);
CREATE INDEX IF NOT EXISTS idx_ai_findings_criterion ON ai_findings(criterion_id);
CREATE INDEX IF NOT EXISTS idx_comparisons_case      ON assessment_comparisons(case_id);
CREATE INDEX IF NOT EXISTS idx_comparisons_org       ON assessment_comparisons(org_id);
CREATE INDEX IF NOT EXISTS idx_comparison_items_comparison ON comparison_items(comparison_id);
CREATE INDEX IF NOT EXISTS idx_resolutions_item      ON finding_resolutions(comparison_item_id);
CREATE INDEX IF NOT EXISTS idx_remediation_org        ON remediation_actions(org_id);
CREATE INDEX IF NOT EXISTS idx_remediation_case       ON remediation_actions(case_id);
CREATE INDEX IF NOT EXISTS idx_remediation_assigned   ON remediation_actions(assigned_to);
CREATE INDEX IF NOT EXISTS idx_remediation_status     ON remediation_actions(org_id, status);
