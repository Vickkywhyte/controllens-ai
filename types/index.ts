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
  created_at: string;
}

export interface Case {
  id: string;
  user_id: string;
  case_reference: string;
  analyst_name: string | null;
  decision: string | null;
  evidence: string;
  created_at: string;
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

export interface AnalysisResult {
  id?: string;
  case_id: string;
  user_id: string;
  reasoning: string;
  decision: string;
  confidence: number;
  citations: Citation[];
  discrepancy_flags: DiscrepancyFlag[];
  created_at?: string;
}
