'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, ChevronDown, Send, CheckCircle, XCircle, AlertTriangle, FileText, Bot, RefreshCw, Scale, GitCompare, MessageSquare, X } from 'lucide-react';
import type { Case, QaCriterion, QaAnswer, QaResult, CaseEvidence, AiRun, AiFinding, ComparisonItem, ResolutionType } from '@/types';

const resultOptions: { value: QaResult; label: string; color: string }[] = [
  { value: 'PASS', label: 'Pass', color: 'text-emerald-400' },
  { value: 'FAIL', label: 'Fail', color: 'text-red-400' },
  { value: 'PARTIAL', label: 'Partial', color: 'text-amber-400' },
  { value: 'NA', label: 'N/A', color: 'text-gray-400' },
];

const outcomeConfig: Record<string, { label: string; color: string; bg: string }> = {
  AGREEMENT: { label: 'Agreement', color: 'text-emerald-400', bg: 'bg-emerald-500/15' },
  CONTRADICTION: { label: 'Contradiction', color: 'text-red-400', bg: 'bg-red-500/15' },
  DIFFERENCE: { label: 'Difference', color: 'text-amber-400', bg: 'bg-amber-500/15' },
  HUMAN_ONLY_FINDING: { label: 'Human only', color: 'text-blue-400', bg: 'bg-blue-500/15' },
  AI_ONLY_FINDING: { label: 'AI only', color: 'text-purple-400', bg: 'bg-purple-500/15' },
  INCONCLUSIVE: { label: 'Inconclusive', color: 'text-gray-400', bg: 'bg-gray-500/15' },
};

const resolutionOptions: { value: ResolutionType; label: string }[] = [
  { value: 'AGREE_WITH_AI', label: 'Agree with AI' },
  { value: 'DISAGREE_WITH_AI', label: 'Disagree with AI' },
  { value: 'PARTIALLY_AGREE', label: 'Partially agree' },
  { value: 'INSUFFICIENT_EVIDENCE', label: 'Insufficient evidence' },
];

interface AnswerState {
  criterion_id: string;
  result: QaResult | null;
  reviewer_comment: string;
}

interface ScorecardOption {
  id: string;
  name: string;
  criteria_count: number;
}

interface ComparisonSummary {
  total: number;
  agreements: number;
  contradictions: number;
  differences: number;
  human_only: number;
  ai_only: number;
  inconclusive: number;
  resolved: number;
}

export default function QaWorkspacePage() {
  const params = useParams();
  const router = useRouter();
  const caseId = params.id as string;

  const [caseData, setCaseData] = useState<Case | null>(null);
  const [evidence, setEvidence] = useState<CaseEvidence[]>([]);
  const [scorecards, setScorecards] = useState<ScorecardOption[]>([]);
  const [selectedScorecard, setSelectedScorecard] = useState<string>('');
  const [criteria, setCriteria] = useState<QaCriterion[]>([]);
  const [answers, setAnswers] = useState<AnswerState[]>([]);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [overallScore, setOverallScore] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [finalOutcome, setFinalOutcome] = useState<string | null>(null);

  const [aiRun, setAiRun] = useState<AiRun | null>(null);
  const [aiFindings, setAiFindings] = useState<(AiFinding & { criterion_name?: string })[]>([]);
  const [aiLoading, setAiLoading] = useState(false);

  // Comparison state
  const [comparisonItems, setComparisonItems] = useState<ComparisonItem[]>([]);
  const [comparisonSummary, setComparisonSummary] = useState<ComparisonSummary | null>(null);
  const [comparisonId, setComparisonId] = useState<string | null>(null);
  const [generatingComparison, setGeneratingComparison] = useState(false);
  const [showComparison, setShowComparison] = useState(false);

  // Resolution modal state
  const [resolveItem, setResolveItem] = useState<ComparisonItem | null>(null);
  const [resolveResolution, setResolveResolution] = useState<ResolutionType | ''>('');
  const [resolveExplanation, setResolveExplanation] = useState('');
  const [resolving, setResolving] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Load case details + evidence
  useEffect(() => {
    async function load() {
      try {
        const [caseRes, evRes] = await Promise.all([
          fetch('/api/cases'),
          fetch(`/api/cases/${caseId}/evidence`),
        ]);
        const caseData = await caseRes.json();
        const evData = await evRes.json();

        const found = (caseData.cases ?? []).find((c: Case) => c.id === caseId);
        if (found) setCaseData(found);
        setEvidence(evData.evidence ?? []);
      } catch { /* handled by empty state */ }
    }
    load();
  }, [caseId]);

  // Load scorecards
  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/scorecards');
        const data = await res.json();
        const sc = data.scorecards ?? [];
        setScorecards(sc);
        if (sc.length > 0) setSelectedScorecard(sc[0].id);
      } catch { /* handled by empty state */ }
    }
    load();
  }, []);

  // Load existing QA review + criteria
  const loadReview = useCallback(async () => {
    if (!caseId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/cases/${caseId}/qa`);
      const data = await res.json();

      if (data.review) {
        setReviewId(data.review.id);
        setSelectedScorecard(data.review.scorecard_id);
        setOverallScore(data.review.overall_score);
        setSubmitted(data.review.status === 'SUBMITTED');
        setFinalOutcome(data.review.final_outcome);

        if (data.review.answers?.length > 0) {
          setAnswers(data.review.answers.map((a: QaAnswer) => ({
            criterion_id: a.criterion_id,
            result: a.result,
            reviewer_comment: a.reviewer_comment ?? '',
          })));
        }
      }
    } catch { /* new review */ } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => { loadReview(); }, [loadReview]);

  // Load AI findings
  const loadAiFindings = useCallback(async () => {
    if (!caseId) return;
    setAiLoading(true);
    try {
      const res = await fetch(`/api/cases/${caseId}/ai-findings`);
      const data = await res.json();
      if (data.ai_run) setAiRun(data.ai_run);
      if (data.findings) setAiFindings(data.findings);
    } catch { /* no findings yet */ } finally {
      setAiLoading(false);
    }
  }, [caseId]);

  useEffect(() => { loadAiFindings(); }, [loadAiFindings]);

  // Load existing comparison
  const loadComparison = useCallback(async () => {
    if (!caseId) return;
    try {
      const res = await fetch(`/api/cases/${caseId}/comparison`);
      const data = await res.json();
      if (data.comparison) {
        setComparisonId(data.comparison.id);
        setComparisonItems(data.items ?? []);
        setComparisonSummary(data.summary ?? null);
        setShowComparison(true);
      } else {
        setComparisonId(null);
        setComparisonItems([]);
        setComparisonSummary(null);
        setShowComparison(false);
      }
    } catch { /* no comparison yet */ }
  }, [caseId]);

  useEffect(() => { loadComparison(); }, [loadComparison]);

  // Fetch criteria from the scorecard
  useEffect(() => {
    if (!selectedScorecard) return;
    async function loadCriteria() {
      try {
        const res = await fetch(`/api/scorecards/${selectedScorecard}/criteria`);
        if (res.ok) {
          const data = await res.json();
          setCriteria(data.criteria ?? []);
        }
      } catch { /* skip */ }
    }
    loadCriteria();
  }, [selectedScorecard]);

  // Initialize answer state when criteria load
  useEffect(() => {
    if (criteria.length === 0) return;
    setAnswers((prev) => {
      const existing = new Map(prev.map((a) => [a.criterion_id, a]));
      return criteria.map((c) => existing.get(c.id) ?? {
        criterion_id: c.id,
        result: null,
        reviewer_comment: '',
      });
    });
  }, [criteria]);

  function updateAnswer(criterionId: string, field: 'result' | 'reviewer_comment', value: string | null) {
    setAnswers((prev) =>
      prev.map((a) =>
        a.criterion_id === criterionId ? { ...a, [field]: value } : a
      )
    );
  }

  async function handleSave() {
    if (!selectedScorecard) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/cases/${caseId}/qa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scorecard_id: selectedScorecard, answers }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed to save'); return; }
      setReviewId(data.review_id);
      setOverallScore(data.overall_score);
    } catch {
      setError('Failed to save review');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError('');
    try {
      await handleSave();

      const res = await fetch(`/api/cases/${caseId}/qa/submit`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed to submit'); return; }
      setSubmitted(true);
      setFinalOutcome(data.final_outcome);
    } catch {
      setError('Failed to submit review');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateComparison() {
    setGeneratingComparison(true);
    setError('');
    try {
      const res = await fetch(`/api/cases/${caseId}/comparison`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed to generate comparison'); return; }
      await loadComparison();
    } catch {
      setError('Failed to generate comparison');
    } finally {
      setGeneratingComparison(false);
    }
  }

  async function handleResolve() {
    if (!resolveItem || !resolveResolution) return;
    setResolving(true);
    try {
      const res = await fetch(`/api/comparisons/${resolveItem.id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution: resolveResolution, explanation: resolveExplanation || null }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed to resolve'); return; }
      setResolveItem(null);
      setResolveResolution('');
      setResolveExplanation('');
      await loadComparison();
    } catch {
      setError('Failed to save resolution');
    } finally {
      setResolving(false);
    }
  }

  const isLocked = submitted;
  const canGenerateComparison = submitted && aiRun?.status === 'COMPLETED';

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex items-center gap-4">
        <button
          onClick={() => router.push('/dashboard/cases')}
          className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
        >
          <ArrowLeft className="w-5 h-5 text-gray-400" />
        </button>
        <div>
          <h1 className="text-xl font-bold">QA Review Workspace</h1>
          <p className="text-gray-400 text-sm">
            {caseData ? `Case: ${caseData.case_reference}` : 'Loading…'}
          </p>
        </div>
        {isLocked && finalOutcome && (
          <div className="ml-auto flex items-center gap-2">
            {finalOutcome === 'PASS' ? (
              <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium bg-emerald-500/15 text-emerald-400">
                <CheckCircle className="w-4 h-4" /> Review Passed
              </span>
            ) : (
              <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium bg-red-500/15 text-red-400">
                <XCircle className="w-4 h-4" /> Review Failed
              </span>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>
      )}

      {/* Comparison summary card + generate button */}
      {canGenerateComparison && (
        <div className="mb-6 bg-gray-900 border border-gray-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Scale className="w-5 h-5 text-cyan-400" />
              <h2 className="font-semibold">Human-AI Comparison</h2>
            </div>
            <div className="flex items-center gap-2">
              {showComparison && (
                <button
                  type="button"
                  onClick={() => setShowComparison(!showComparison)}
                  className="px-3 py-1.5 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg transition-colors"
                >
                  {comparisonItems.length > 0 ? 'Toggle view' : 'Hide'}
                </button>
              )}
              <button
                type="button"
                disabled={generatingComparison}
                onClick={handleGenerateComparison}
                className="flex items-center gap-2 px-4 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-medium rounded-lg transition-colors text-sm"
              >
                {generatingComparison ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCompare className="w-4 h-4" />}
                {comparisonId ? 'Regenerate' : 'Generate comparison'}
              </button>
            </div>
          </div>

          {comparisonSummary && (
            <div className="grid grid-cols-4 gap-3">
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-3 text-center">
                <div className="text-2xl font-bold text-emerald-400">{comparisonSummary.agreements}</div>
                <div className="text-emerald-400/70 text-xs">Agreements</div>
              </div>
              <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-center">
                <div className="text-2xl font-bold text-red-400">{comparisonSummary.contradictions}</div>
                <div className="text-red-400/70 text-xs">Contradictions</div>
              </div>
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-3 text-center">
                <div className="text-2xl font-bold text-amber-400">{comparisonSummary.differences}</div>
                <div className="text-amber-400/70 text-xs">Differences</div>
              </div>
              <div className="bg-cyan-500/10 border border-cyan-500/20 rounded-lg p-3 text-center">
                <div className="text-2xl font-bold text-cyan-400">{comparisonSummary.resolved}</div>
                <div className="text-cyan-400/70 text-xs">Resolved</div>
              </div>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="p-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-gray-500" />
        </div>
      ) : showComparison && comparisonItems.length > 0 ? (
        /* ---- COMPARISON VIEW: Three-column per criterion ---- */
        <div className="space-y-3">
          {comparisonItems.map((item) => {
            const oc = outcomeConfig[item.comparison_outcome] ?? outcomeConfig.INCONCLUSIVE;
            return (
              <div key={item.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                {/* Criterion header + outcome badge */}
                <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
                  <span className="text-sm font-medium text-white">{item.criterion_name}</span>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${oc.bg} ${oc.color}`}>
                      {oc.label}
                    </span>
                    {item.comparison_outcome !== 'AGREEMENT' && item.comparison_outcome !== 'INCONCLUSIVE' && (
                      <button
                        type="button"
                        onClick={() => {
                          setResolveItem(item);
                          setResolveResolution(item.resolution?.resolution as ResolutionType ?? '');
                          setResolveExplanation(item.resolution?.explanation ?? '');
                        }}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                          item.resolution
                            ? 'bg-cyan-500/15 text-cyan-400 hover:bg-cyan-500/25'
                            : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
                        }`}
                      >
                        <MessageSquare className="w-3 h-3" />
                        {item.resolution ? 'Resolved' : 'Resolve'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Three columns: Human QA | AI Assessment | Explanation */}
                <div className="grid grid-cols-3 divide-x divide-gray-800">
                  {/* Human QA */}
                  <div className="p-4">
                    <div className="text-[11px] text-gray-500 font-medium uppercase tracking-wider mb-2">Human QA</div>
                    {item.qa_result ? (
                      <>
                        <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                          item.qa_result === 'PASS' ? 'bg-emerald-500/15 text-emerald-400' :
                          item.qa_result === 'FAIL' ? 'bg-red-500/15 text-red-400' :
                          item.qa_result === 'PARTIAL' ? 'bg-amber-500/15 text-amber-400' :
                          'bg-gray-500/15 text-gray-400'
                        }`}>{item.qa_result}</span>
                        {item.qa_comment && (
                          <p className="text-gray-500 text-xs mt-2 leading-relaxed">&ldquo;{item.qa_comment}&rdquo;</p>
                        )}
                      </>
                    ) : (
                      <span className="text-gray-600 text-xs">No assessment</span>
                    )}
                  </div>

                  {/* AI Assessment */}
                  <div className="p-4">
                    <div className="text-[11px] text-gray-500 font-medium uppercase tracking-wider mb-2">AI Assessment</div>
                    {item.ai_outcome ? (
                      <>
                        <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                          item.ai_outcome === 'PASS' ? 'bg-emerald-500/15 text-emerald-400' :
                          item.ai_outcome === 'FAIL' ? 'bg-red-500/15 text-red-400' :
                          item.ai_outcome === 'PARTIAL' ? 'bg-amber-500/15 text-amber-400' :
                          'bg-gray-500/15 text-gray-400'
                        }`}>{item.ai_outcome}</span>
                        {item.ai_confidence !== null && item.ai_confidence !== undefined && (
                          <div className="mt-2 flex items-center gap-2">
                            <div className="flex-1 h-1 bg-gray-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  item.ai_confidence >= 80 ? 'bg-emerald-500' :
                                  item.ai_confidence >= 50 ? 'bg-amber-500' : 'bg-red-500'
                                }`}
                                style={{ width: `${item.ai_confidence}%` }}
                              />
                            </div>
                            <span className="text-gray-600 text-[10px]">{item.ai_confidence}%</span>
                          </div>
                        )}
                        {item.ai_explanation && (
                          <p className="text-gray-500 text-xs mt-2 leading-relaxed line-clamp-3">{item.ai_explanation}</p>
                        )}
                      </>
                    ) : (
                      <span className="text-gray-600 text-xs">No assessment</span>
                    )}
                  </div>

                  {/* Comparison / Resolution */}
                  <div className="p-4">
                    <div className="text-[11px] text-gray-500 font-medium uppercase tracking-wider mb-2">Comparison</div>
                    <p className="text-gray-400 text-xs leading-relaxed">{item.explanation}</p>
                    {item.resolution && (
                      <div className="mt-3 p-2.5 bg-cyan-500/10 border border-cyan-500/20 rounded-lg">
                        <div className="text-cyan-400 text-xs font-medium">{item.resolution.resolution.replace(/_/g, ' ')}</div>
                        {item.resolution.explanation && (
                          <p className="text-cyan-300/70 text-[11px] mt-1">{item.resolution.explanation}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ---- STANDARD QA VIEW ---- */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT: Case details */}
          <div className="lg:col-span-3 space-y-4">
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
              <h2 className="font-semibold text-sm text-gray-300 mb-3">Case details</h2>

              {caseData && (
                <div className="space-y-3 text-sm">
                  <div>
                    <span className="text-gray-500 text-xs block">Reference</span>
                    <span className="text-white">{caseData.case_reference}</span>
                  </div>
                  <div>
                    <span className="text-gray-500 text-xs block">Analyst decision</span>
                    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                      caseData.analyst_decision === 'Approve' ? 'bg-emerald-500/15 text-emerald-400' :
                      caseData.analyst_decision === 'Reject' ? 'bg-red-500/15 text-red-400' :
                      caseData.analyst_decision === 'Escalate' ? 'bg-amber-500/15 text-amber-400' :
                      'bg-gray-500/15 text-gray-400'
                    }`}>{caseData.analyst_decision || 'None'}</span>
                  </div>
                  {caseData.analyst_name && (
                    <div>
                      <span className="text-gray-500 text-xs block">Analyst</span>
                      <span className="text-gray-300">{caseData.analyst_name}</span>
                    </div>
                  )}
                  {caseData.policy_category && (
                    <div>
                      <span className="text-gray-500 text-xs block">Framework</span>
                      <span className="text-gray-300">{caseData.policy_category}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Evidence text */}
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
              <h2 className="font-semibold text-sm text-gray-300 mb-3">Evidence</h2>
              <p className="text-gray-400 text-xs whitespace-pre-wrap leading-relaxed">
                {caseData?.evidence || 'No evidence recorded.'}
              </p>
            </div>

            {/* Investigation narrative */}
            {caseData?.investigation_narrative && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
                <h2 className="font-semibold text-sm text-gray-300 mb-3">Investigation narrative</h2>
                <p className="text-gray-400 text-xs whitespace-pre-wrap leading-relaxed">
                  {caseData.investigation_narrative}
                </p>
              </div>
            )}

            {/* Uploaded evidence files */}
            {evidence.length > 0 && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
                <h2 className="font-semibold text-sm text-gray-300 mb-3">Attachments ({evidence.length})</h2>
                <div className="space-y-2">
                  {evidence.map((ev) => (
                    <div key={ev.id} className="flex items-center gap-2 text-xs">
                      <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="text-gray-300 truncate">{ev.filename}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* CENTER: Scorecard */}
          <div className="lg:col-span-6">
            <div className="bg-gray-900 border border-gray-800 rounded-xl">
              <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                <h2 className="font-semibold">Scorecard</h2>
                {overallScore !== null && (
                  <span className={`text-sm font-bold ${
                    overallScore >= 80 ? 'text-emerald-400' :
                    overallScore >= 50 ? 'text-amber-400' : 'text-red-400'
                  }`}>
                    Score: {overallScore}%
                  </span>
                )}
              </div>

              {/* Scorecard selector */}
              {!isLocked && scorecards.length > 1 && (
                <div className="px-5 py-3 border-b border-gray-800">
                  <div className="relative">
                    <select
                      value={selectedScorecard}
                      onChange={(e) => setSelectedScorecard(e.target.value)}
                      disabled={!!reviewId}
                      className="w-full appearance-none px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-emerald-500 pr-8 disabled:opacity-50"
                    >
                      {scorecards.map((sc) => (
                        <option key={sc.id} value={sc.id}>{sc.name} ({sc.criteria_count} criteria)</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
                  </div>
                </div>
              )}

              {/* Criteria list */}
              {criteria.length === 0 ? (
                <div className="p-8 text-center text-gray-500 text-sm">
                  {scorecards.length === 0
                    ? 'No scorecards available. Create one in the scorecards section.'
                    : 'Loading criteria…'
                  }
                </div>
              ) : (
                <div className="divide-y divide-gray-800">
                  {criteria.map((c) => {
                    const answer = answers.find((a) => a.criterion_id === c.id);
                    return (
                      <div key={c.id} className="px-5 py-4">
                        <div className="flex items-start gap-3">
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-white">{c.criterion_name}</span>
                              {c.is_mandatory && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-500/15 text-red-400">Required</span>
                              )}
                              <span className="text-gray-600 text-xs">weight: {c.weight}</span>
                            </div>
                            {c.description && (
                              <p className="text-gray-500 text-xs mt-1">{c.description}</p>
                            )}
                          </div>

                          {/* Result selector */}
                          <div className="shrink-0">
                            {isLocked ? (
                              <span className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                                answer?.result === 'PASS' ? 'bg-emerald-500/15 text-emerald-400' :
                                answer?.result === 'FAIL' ? 'bg-red-500/15 text-red-400' :
                                answer?.result === 'PARTIAL' ? 'bg-amber-500/15 text-amber-400' :
                                'bg-gray-500/15 text-gray-400'
                              }`}>{answer?.result || '—'}</span>
                            ) : (
                              <div className="flex gap-1">
                                {resultOptions.map((opt) => (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => updateAnswer(c.id, 'result', answer?.result === opt.value ? null : opt.value)}
                                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                                      answer?.result === opt.value
                                        ? opt.value === 'PASS' ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                                        : opt.value === 'FAIL' ? 'bg-red-500/20 text-red-400 ring-1 ring-red-500/40'
                                        : opt.value === 'PARTIAL' ? 'bg-amber-500/20 text-amber-400 ring-1 ring-amber-500/40'
                                        : 'bg-gray-500/20 text-gray-300 ring-1 ring-gray-500/40'
                                        : 'bg-gray-800 text-gray-500 hover:text-gray-300'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Comment */}
                        {isLocked ? (
                          answer?.reviewer_comment && (
                            <div className="mt-2 ml-0 text-xs text-gray-400 italic">
                              &ldquo;{answer.reviewer_comment}&rdquo;
                            </div>
                          )
                        ) : (
                          <textarea
                            rows={1}
                            value={answer?.reviewer_comment ?? ''}
                            onChange={(e) => updateAnswer(c.id, 'reviewer_comment', e.target.value)}
                            className="mt-2 w-full px-3 py-1.5 bg-gray-800/50 border border-gray-700/50 rounded-lg text-gray-300 placeholder-gray-600 focus:outline-none focus:border-gray-600 text-xs resize-none"
                            placeholder="Add a comment…"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Actions */}
              {!isLocked && criteria.length > 0 && (
                <div className="px-5 py-4 border-t border-gray-800 flex items-center gap-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="flex items-center gap-2 px-4 py-2 border border-gray-700 text-gray-300 hover:text-white rounded-lg transition-colors text-sm disabled:opacity-50"
                  >
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                    Save draft
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmit}
                    className="flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium rounded-lg transition-colors text-sm"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <Send className="w-4 h-4" />
                    Submit review
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: AI Findings */}
          <div className="lg:col-span-3 space-y-4">
            <div className="bg-gray-900 border border-gray-800 rounded-xl">
              <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-purple-400" />
                  <h2 className="font-semibold text-sm text-gray-300">AI assessment</h2>
                </div>
                <button
                  type="button"
                  onClick={loadAiFindings}
                  disabled={aiLoading}
                  className="p-1.5 hover:bg-gray-800 rounded-lg transition-colors text-gray-500 hover:text-gray-300 disabled:opacity-50"
                  title="Refresh"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {aiLoading && !aiRun ? (
                <div className="p-6 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-gray-500" />
                </div>
              ) : !aiRun ? (
                <div className="p-6 text-center">
                  <AlertTriangle className="w-6 h-6 text-gray-700 mx-auto mb-2" />
                  <p className="text-gray-500 text-xs">No AI assessment yet.</p>
                  <p className="text-gray-600 text-[11px] mt-1">Run analysis from the Analysis page to generate findings.</p>
                </div>
              ) : (
                <div>
                  {/* Run status header */}
                  <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      aiRun.status === 'COMPLETED' ? 'bg-emerald-500/15 text-emerald-400' :
                      aiRun.status === 'PROCESSING' ? 'bg-blue-500/15 text-blue-400' :
                      aiRun.status === 'FAILED' ? 'bg-red-500/15 text-red-400' :
                      'bg-gray-500/15 text-gray-400'
                    }`}>{aiRun.status}</span>
                    {aiRun.processing_time_ms && (
                      <span className="text-gray-600 text-[11px]">{(aiRun.processing_time_ms / 1000).toFixed(1)}s</span>
                    )}
                  </div>

                  {aiRun.status === 'FAILED' && aiRun.error_message && (
                    <div className="px-5 py-3 text-red-400 text-xs">{aiRun.error_message}</div>
                  )}

                  {/* AI Findings list */}
                  {aiFindings.length > 0 && (
                    <div className="divide-y divide-gray-800">
                      {aiFindings.map((f) => {
                        const humanAnswer = answers.find((a) => a.criterion_id === f.criterion_id);
                        const disagreement = humanAnswer?.result && f.outcome !== humanAnswer.result;

                        return (
                          <div key={f.id} className={`px-5 py-3 ${disagreement ? 'bg-amber-500/5' : ''}`}>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-gray-300 truncate">
                                {f.criterion_name || 'Unknown criterion'}
                              </span>
                              <span className={`px-2 py-0.5 rounded text-[11px] font-medium shrink-0 ${
                                f.outcome === 'PASS' ? 'bg-emerald-500/15 text-emerald-400' :
                                f.outcome === 'FAIL' ? 'bg-red-500/15 text-red-400' :
                                f.outcome === 'PARTIAL' ? 'bg-amber-500/15 text-amber-400' :
                                'bg-gray-500/15 text-gray-400'
                              }`}>{f.outcome}</span>
                            </div>

                            {disagreement && (
                              <div className="mt-1 flex items-center gap-1.5">
                                <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                                <span className="text-amber-400 text-[11px] font-medium">
                                  Disagrees with QA ({humanAnswer?.result})
                                </span>
                              </div>
                            )}

                            {f.explanation && (
                              <p className="text-gray-500 text-[11px] mt-1.5 leading-relaxed line-clamp-3">
                                {f.explanation}
                              </p>
                            )}
                            {f.policy_reference && (
                              <p className="text-gray-600 text-[11px] mt-1">
                                Policy: {f.policy_reference}
                              </p>
                            )}
                            {f.confidence !== null && (
                              <div className="mt-1.5 flex items-center gap-2">
                                <div className="flex-1 h-1 bg-gray-800 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      f.confidence >= 80 ? 'bg-emerald-500' :
                                      f.confidence >= 50 ? 'bg-amber-500' : 'bg-red-500'
                                    }`}
                                    style={{ width: `${f.confidence}%` }}
                                  />
                                </div>
                                <span className="text-gray-600 text-[10px]">{f.confidence}%</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Three-way reconciliation legend */}
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <p className="text-gray-600 text-[11px] text-center">
                Three-way reconciliation: Analyst &rarr; QA &rarr; AI
              </p>
              <div className="flex justify-center gap-4 mt-2">
                <span className="flex items-center gap-1 text-[10px] text-gray-500">
                  <span className="w-2 h-2 rounded-full bg-emerald-500/50" /> Agree
                </span>
                <span className="flex items-center gap-1 text-[10px] text-gray-500">
                  <span className="w-2 h-2 rounded-full bg-amber-500/50" /> Disagree
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resolution Modal */}
      {resolveItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-lg mx-4 shadow-2xl">
            <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-white">Resolve discrepancy</h3>
                <p className="text-gray-400 text-xs mt-0.5">{resolveItem.criterion_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setResolveItem(null)}
                className="p-1.5 hover:bg-gray-800 rounded-lg transition-colors"
              >
                <X className="w-4 h-4 text-gray-500" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-4">
              {/* Summary */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="p-3 bg-gray-800 rounded-lg">
                  <div className="text-gray-500 text-[11px] mb-1">QA assessment</div>
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                    resolveItem.qa_result === 'PASS' ? 'bg-emerald-500/15 text-emerald-400' :
                    resolveItem.qa_result === 'FAIL' ? 'bg-red-500/15 text-red-400' :
                    resolveItem.qa_result === 'PARTIAL' ? 'bg-amber-500/15 text-amber-400' :
                    'bg-gray-500/15 text-gray-400'
                  }`}>{resolveItem.qa_result || 'N/A'}</span>
                </div>
                <div className="p-3 bg-gray-800 rounded-lg">
                  <div className="text-gray-500 text-[11px] mb-1">AI assessment</div>
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                    resolveItem.ai_outcome === 'PASS' ? 'bg-emerald-500/15 text-emerald-400' :
                    resolveItem.ai_outcome === 'FAIL' ? 'bg-red-500/15 text-red-400' :
                    resolveItem.ai_outcome === 'PARTIAL' ? 'bg-amber-500/15 text-amber-400' :
                    'bg-gray-500/15 text-gray-400'
                  }`}>{resolveItem.ai_outcome || 'N/A'}</span>
                </div>
              </div>

              {/* Resolution selection */}
              <div>
                <label className="text-sm text-gray-300 font-medium block mb-2">Resolution</label>
                <div className="grid grid-cols-2 gap-2">
                  {resolutionOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setResolveResolution(opt.value)}
                      className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors border ${
                        resolveResolution === opt.value
                          ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
                          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Explanation */}
              <div>
                <label className="text-sm text-gray-300 font-medium block mb-2">Explanation (optional)</label>
                <textarea
                  rows={3}
                  value={resolveExplanation}
                  onChange={(e) => setResolveExplanation(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-cyan-500 resize-none"
                  placeholder="Why did you choose this resolution?"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-gray-800 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setResolveItem(null)}
                className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!resolveResolution || resolving}
                onClick={handleResolve}
                className="flex items-center gap-2 px-5 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-medium rounded-lg transition-colors text-sm"
              >
                {resolving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save resolution
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
