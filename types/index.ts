export interface User {
  id: string;
  email: string;
  name: string;
  created_at: string;
}

export interface Policy {
  id: string;
  user_id: string;
  title: string;
  content: string;
  category: string;
  filename: string | null;
  version: number;
  is_active: boolean;
  created_at: string;
}

export type CaseStatus = 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'COMPLETED';

export interface Case {
  id: string;
  user_id: string;
  case_reference: string;
  analyst_name: string | null;
  analyst_decision: string | null;
  decision: string | null;
  evidence: string;
  policy_category: string | null;
  investigation_narrative: string | null;
  risk_assessment: string | null;
  decision_rationale: string | null;
  status: CaseStatus;
  created_at: string;
}

export interface CaseEvidence {
  id: string;
  case_id: string;
  filename: string;
  file_type: string;
  file_size: number;
  uploaded_at: string;
}

export interface QaScorecard {
  id: string;
  name: string;
  review_type: string;
  description: string | null;
  created_at: string;
}

export interface QaCriterion {
  id: string;
  scorecard_id: string;
  criterion_name: string;
  description: string | null;
  weight: number;
  is_mandatory: boolean;
  sort_order: number;
}

export type QaResult = 'PASS' | 'FAIL' | 'PARTIAL' | 'NA';

export interface QaAnswer {
  id: string;
  qa_review_id: string;
  criterion_id: string;
  result: QaResult | null;
  reviewer_comment: string | null;
  created_at: string;
}

export interface QaReview {
  id: string;
  case_id: string;
  reviewer_id: string;
  scorecard_id: string;
  overall_score: number | null;
  final_outcome: string | null;
  status: 'DRAFT' | 'SUBMITTED';
  submitted_at: string | null;
  created_at: string;
  answers?: QaAnswer[];
}

export type AiRunStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface AiRun {
  id: string;
  case_id: string;
  model: string;
  prompt_version: string;
  status: AiRunStatus;
  token_usage: number | null;
  processing_time_ms: number | null;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  findings?: AiFinding[];
}

export interface AiFinding {
  id: string;
  ai_run_id: string;
  criterion_id: string;
  outcome: 'PASS' | 'FAIL' | 'PARTIAL' | 'NA';
  explanation: string | null;
  policy_reference: string | null;
  evidence_reference: string | null;
  confidence: number | null;
  created_at: string;
}

export type ComparisonOutcome = 'AGREEMENT' | 'CONTRADICTION' | 'HUMAN_ONLY_FINDING' | 'AI_ONLY_FINDING' | 'DIFFERENCE' | 'INCONCLUSIVE';
export type ResolutionType = 'AGREE_WITH_AI' | 'DISAGREE_WITH_AI' | 'PARTIALLY_AGREE' | 'INSUFFICIENT_EVIDENCE';

export interface AssessmentComparison {
  id: string;
  org_id: string;
  case_id: string;
  qa_review_id: string;
  ai_run_id: string;
  status: 'PENDING' | 'COMPLETED';
  created_at: string;
  items?: ComparisonItem[];
}

export interface ComparisonItem {
  id: string;
  comparison_id: string;
  criterion_id: string;
  qa_answer_id: string | null;
  ai_finding_id: string | null;
  comparison_outcome: ComparisonOutcome;
  explanation: string | null;
  created_at: string;
  criterion_name?: string;
  qa_result?: string | null;
  qa_comment?: string | null;
  ai_outcome?: string | null;
  ai_explanation?: string | null;
  ai_confidence?: number | null;
  resolution?: FindingResolution | null;
}

export interface FindingResolution {
  id: string;
  comparison_item_id: string;
  resolution: ResolutionType;
  explanation: string | null;
  resolved_by: string;
  resolved_at: string;
}

export type RemediationStatus = 'OPEN' | 'IN_PROGRESS' | 'PENDING_VALIDATION' | 'COMPLETED' | 'OVERDUE';

export interface RemediationAction {
  id: string;
  org_id: string;
  case_id: string;
  comparison_item_id: string | null;
  description: string;
  root_cause: string | null;
  assigned_to: string;
  due_date: string | null;
  status: RemediationStatus;
  validation_notes: string | null;
  created_at: string;
  closed_at: string | null;
}

export interface Citation {
  policy_name: string;
  excerpt: string;
  relevance: string;
}

export interface DiscrepancyFlag {
  issue: string;
  severity: 'low' | 'medium' | 'high';
  recommendation: string;
}

export interface SimilarCaseRef {
  case_reference: string;
  decision: string | null;
  evidence_summary: string;
  similarity: number;
}

export interface AnalysisResult {
  id?: string;
  case_id: string;
  user_id: string;
  reasoning: string;
  decision: string;
  confidence: number;
  citations: Citation[];
  discrepancy_flags: DiscrepancyFlag[];
  consistency_flag: boolean;
  similar_cases: SimilarCaseRef[];
  created_at?: string;
}
