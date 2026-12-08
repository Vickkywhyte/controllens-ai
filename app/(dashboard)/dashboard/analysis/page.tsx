'use client';

import { useState, useEffect } from 'react';
import { Microscope, Loader2, ChevronDown, AlertTriangle, BookOpen, CheckCircle, XCircle, Clock, Scale } from 'lucide-react';
import type { Case, AnalysisResult } from '@/types';

const decisionConfig: Record<string, { label: string; icon: typeof CheckCircle; color: string; bg: string }> = {
  COMPLIANT: { label: 'Compliant', icon: CheckCircle, color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/20' },
  NON_COMPLIANT: { label: 'Non-Compliant', icon: XCircle, color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/20' },
  REQUIRES_REVIEW: { label: 'Requires Review', icon: Clock, color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/20' },
};

const severityColors: Record<string, string> = {
  low: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  medium: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  high: 'bg-red-500/10 text-red-400 border-red-500/20',
};

export default function AnalysisPage() {
  const [cases, setCases] = useState<Case[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchingCases, setFetchingCases] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/cases')
      .then((r) => r.json())
      .then((d) => setCases(d.cases ?? []))
      .finally(() => setFetchingCases(false));
  }, []);

  async function runAnalysis() {
    if (!selectedCaseId) return;
    setError('');
    setAnalysis(null);
    setLoading(true);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ case_id: selectedCaseId }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Analysis failed'); return; }

      // The refactored analyze route returns ai_run metadata.
      // Map it to the AnalysisResult shape the UI expects.
      setAnalysis({
        case_id: selectedCaseId,
        user_id: '',
        reasoning: data.summary ?? 'See QA workspace for detailed per-criterion findings.',
        decision: data.overall_assessment ?? 'REQUIRES_REVIEW',
        confidence: data.overall_confidence ?? 0,
        citations: [],
        discrepancy_flags: [],
        consistency_flag: false,
        similar_cases: [],
      });
    } catch {
      setError('Analysis failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  const decision = analysis ? (decisionConfig[analysis.decision] ?? decisionConfig.REQUIRES_REVIEW) : null;

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Analysis</h1>
        <p className="text-gray-400 mt-1 text-sm">Select a case and run AI compliance analysis</p>
      </div>

      {/* Case selector */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 mb-6">
        <h2 className="font-semibold mb-4">Select a case</h2>
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>
        )}
        <div className="flex gap-3 flex-wrap">
          <div className="relative flex-1 min-w-48">
            <select
              value={selectedCaseId ?? ''}
              onChange={(e) => { setSelectedCaseId(e.target.value || null); setAnalysis(null); }}
              className="w-full appearance-none px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-emerald-500 transition-colors text-sm pr-8"
            >
              <option value="">— Choose a case —</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.case_reference} [{c.status}]
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
          </div>
          <button
            onClick={runAnalysis}
            disabled={!selectedCaseId || loading}
            className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors text-sm shrink-0"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Microscope className="w-4 h-4" />}
            {loading ? 'Analyzing…' : 'Run analysis'}
          </button>
        </div>
        {fetchingCases && cases.length === 0 && (
          <p className="text-gray-500 text-sm mt-3">Loading cases…</p>
        )}
        {!fetchingCases && cases.length === 0 && (
          <p className="text-gray-500 text-sm mt-3">No cases found. Create one in the Cases section first.</p>
        )}
      </div>

      {/* Loading state */}
      {loading && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-12 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-400 mx-auto mb-3" />
          <p className="text-gray-400 text-sm">Running AI analysis against your policies…</p>
        </div>
      )}

      {/* Results */}
      {analysis && decision && !loading && (
        <div className="space-y-5">
          {/* Decision banner */}
          <div className={`flex items-center gap-3 p-5 rounded-xl border ${decision.bg}`}>
            <decision.icon className={`w-6 h-6 ${decision.color} shrink-0`} />
            <div>
              <div className={`font-semibold ${decision.color}`}>{decision.label}</div>
              <div className="text-gray-400 text-sm">Confidence: {analysis.confidence}%</div>
            </div>
          </div>

          {/* Consistency banner */}
          {analysis.consistency_flag !== undefined && (
            <div className={`flex items-center gap-3 p-5 rounded-xl border ${
              analysis.consistency_flag
                ? 'bg-red-500/10 border-red-500/20'
                : 'bg-emerald-500/10 border-emerald-500/20'
            }`}>
              <Scale className={`w-6 h-6 shrink-0 ${analysis.consistency_flag ? 'text-red-400' : 'text-emerald-400'}`} />
              <div>
                <div className={`font-semibold ${analysis.consistency_flag ? 'text-red-400' : 'text-emerald-400'}`}>
                  {analysis.consistency_flag ? 'Inconsistency Detected' : 'Decision Consistent'}
                </div>
                <div className="text-gray-400 text-sm">
                  {analysis.consistency_flag
                    ? 'This decision differs from similar historical cases — review recommended.'
                    : 'This decision aligns with similar historical cases.'}
                </div>
              </div>
            </div>
          )}

          {/* Similar historical cases */}
          {analysis.similar_cases && analysis.similar_cases.length > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
              <h3 className="font-semibold mb-4 flex items-center gap-2">
                <Scale className="w-4 h-4 text-cyan-400" />
                Similar Historical Cases ({analysis.similar_cases.length})
              </h3>
              <div className="space-y-3">
                {analysis.similar_cases.map((sc, i) => (
                  <div key={i} className="border border-gray-700 rounded-lg p-4 bg-gray-800/50">
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <span className="text-sm font-medium text-cyan-300">{sc.case_reference}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {sc.decision && (
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            sc.decision === 'COMPLIANT' || sc.decision === 'Approve'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : sc.decision === 'NON_COMPLIANT' || sc.decision === 'Reject'
                                ? 'bg-red-500/15 text-red-400'
                                : 'bg-amber-500/15 text-amber-400'
                          }`}>
                            {sc.decision}
                          </span>
                        )}
                        <span className="text-xs text-gray-500">
                          {Math.round((sc.similarity ?? 0) * 100)}% similar
                        </span>
                      </div>
                    </div>
                    <p className="text-gray-400 text-xs line-clamp-2">{sc.evidence_summary}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Reasoning */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
            <h3 className="font-semibold mb-3 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-cyan-400" />
              Reasoning
            </h3>
            <p className="text-gray-300 text-sm leading-relaxed whitespace-pre-wrap">{analysis.reasoning}</p>
          </div>

          {/* Citations */}
          {analysis.citations.length > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
              <h3 className="font-semibold mb-4 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-purple-400" />
                Policy Citations ({analysis.citations.length})
              </h3>
              <div className="space-y-4">
                {analysis.citations.map((cite, i) => (
                  <div key={i} className="border border-gray-700 rounded-lg p-4 bg-gray-800/50">
                    <div className="text-sm font-medium text-purple-300 mb-2">{cite.policy_name}</div>
                    <blockquote className="border-l-2 border-purple-500/50 pl-3 text-gray-300 text-sm italic mb-2">
                      {cite.excerpt}
                    </blockquote>
                    <div className="text-gray-500 text-xs">{cite.relevance}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Discrepancy flags */}
          {analysis.discrepancy_flags.length > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
              <h3 className="font-semibold mb-4 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                Discrepancy Flags ({analysis.discrepancy_flags.length})
              </h3>
              <div className="space-y-3">
                {analysis.discrepancy_flags.map((flag, i) => (
                  <div key={i} className="border border-gray-700 rounded-lg p-4">
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <span className="text-sm font-medium">{flag.issue}</span>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium border shrink-0 ${severityColors[flag.severity] ?? severityColors.medium}`}>
                        {flag.severity}
                      </span>
                    </div>
                    <div className="text-gray-400 text-xs">
                      <span className="text-emerald-400 font-medium">Recommendation: </span>
                      {flag.recommendation}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
