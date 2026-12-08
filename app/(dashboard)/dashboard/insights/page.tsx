'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Loader2, CheckCircle, Scale, AlertTriangle, XCircle,
  TrendingUp, Eye, Bot, User,
} from 'lucide-react';

interface InsightsData {
  cases_reviewed: number;
  avg_qa_score: number;
  agreement_rate: number;
  total_comparisons: number;
  contradictions: number;
  differences: number;
  ai_only_findings: number;
  human_only_findings: number;
  resolved_count: number;
  top_failed_criteria: { criterion_name: string; fail_count: number }[];
  top_ai_findings: { criterion_name: string; outcome: string; finding_count: number }[];
  unresolved_contradictions: {
    case_id: string;
    case_reference: string;
    status: string;
    comparison_date: string;
    unresolved_count: number;
  }[];
}

export default function InsightsPage() {
  const [data, setData] = useState<InsightsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/insights');
        const json = await res.json();
        if (!res.ok) { setError(json.error || 'Failed to load'); return; }
        setData(json);
      } catch {
        setError('Failed to load insights');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center items-center py-24">
        <Loader2 className="w-6 h-6 animate-spin text-gray-500" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6">
        <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
          {error || 'No data available'}
        </div>
      </div>
    );
  }

  const maxFailCount = Math.max(...(data.top_failed_criteria.map((c) => c.fail_count)), 1);
  const maxAiCount = Math.max(...(data.top_ai_findings.map((f) => f.finding_count)), 1);

  const stats = [
    {
      label: 'Cases Reviewed',
      value: data.cases_reviewed,
      icon: CheckCircle,
      color: 'text-emerald-400',
      bg: 'bg-emerald-500/10',
    },
    {
      label: 'Avg QA Score',
      value: data.avg_qa_score ? `${data.avg_qa_score}%` : '—',
      icon: TrendingUp,
      color: 'text-cyan-400',
      bg: 'bg-cyan-500/10',
    },
    {
      label: 'Agreement Rate',
      value: `${data.agreement_rate}%`,
      icon: Scale,
      color: data.agreement_rate >= 70 ? 'text-emerald-400' : data.agreement_rate >= 40 ? 'text-amber-400' : 'text-red-400',
      bg: data.agreement_rate >= 70 ? 'bg-emerald-500/10' : data.agreement_rate >= 40 ? 'bg-amber-500/10' : 'bg-red-500/10',
    },
    {
      label: 'Contradictions',
      value: data.contradictions,
      icon: XCircle,
      color: 'text-red-400',
      bg: 'bg-red-500/10',
    },
    {
      label: 'AI-Only Findings',
      value: data.ai_only_findings,
      icon: Bot,
      color: 'text-purple-400',
      bg: 'bg-purple-500/10',
    },
    {
      label: 'Human-Only Findings',
      value: data.human_only_findings,
      icon: User,
      color: 'text-blue-400',
      bg: 'bg-blue-500/10',
    },
  ];

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Insights</h1>
        <p className="text-gray-400 mt-1 text-sm">QA performance and AI-discrepancy patterns across your organisation</p>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-8">
        {stats.map(({ label, value, icon: Icon, color, bg }) => (
          <div key={label} className="bg-gray-900 border border-gray-800 rounded-xl p-5">
            <div className={`inline-flex p-2 rounded-lg ${bg} mb-3`}>
              <Icon className={`w-5 h-5 ${color}`} />
            </div>
            <div className="text-2xl font-bold">{value}</div>
            <div className="text-gray-400 text-sm mt-0.5">{label}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        {/* Most Frequently Failed Criteria */}
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-5">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <h2 className="font-semibold">Most Frequently Failed Criteria</h2>
          </div>
          {data.top_failed_criteria.length === 0 ? (
            <p className="text-gray-500 text-sm">No QA failures recorded yet.</p>
          ) : (
            <div className="space-y-4">
              {data.top_failed_criteria.map((c) => (
                <div key={c.criterion_name}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm text-gray-300 truncate mr-3">{c.criterion_name}</span>
                    <span className="text-red-400 text-sm font-bold shrink-0">{c.fail_count}</span>
                  </div>
                  <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-red-500 rounded-full transition-all duration-500"
                      style={{ width: `${(c.fail_count / maxFailCount) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Most Common AI Findings */}
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-5">
            <Bot className="w-4 h-4 text-purple-400" />
            <h2 className="font-semibold">Top AI Findings (Fail / Partial)</h2>
          </div>
          {data.top_ai_findings.length === 0 ? (
            <p className="text-gray-500 text-sm">No AI findings recorded yet.</p>
          ) : (
            <div className="space-y-4">
              {data.top_ai_findings.map((f, i) => (
                <div key={`${f.criterion_name}-${f.outcome}-${i}`}>
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2 truncate mr-3">
                      <span className="text-sm text-gray-300 truncate">{f.criterion_name}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                        f.outcome === 'FAIL' ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'
                      }`}>{f.outcome}</span>
                    </div>
                    <span className="text-purple-400 text-sm font-bold shrink-0">{f.finding_count}</span>
                  </div>
                  <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        f.outcome === 'FAIL' ? 'bg-purple-500' : 'bg-purple-400'
                      }`}
                      style={{ width: `${(f.finding_count / maxAiCount) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Comparison resolution progress */}
      {data.total_comparisons > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 mb-8">
          <div className="flex items-center gap-2 mb-4">
            <Eye className="w-4 h-4 text-cyan-400" />
            <h2 className="font-semibold">Resolution Progress</h2>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="text-center">
              <div className="text-3xl font-bold text-cyan-400">{data.total_comparisons}</div>
              <div className="text-gray-500 text-xs mt-1">Comparisons run</div>
            </div>
            <div className="text-center">
              <div className="text-3xl font-bold text-emerald-400">{data.resolved_count}</div>
              <div className="text-gray-500 text-xs mt-1">Items resolved</div>
            </div>
            <div className="text-center">
              <div className="text-3xl font-bold text-amber-400">{data.differences}</div>
              <div className="text-gray-500 text-xs mt-1">Differences</div>
            </div>
            <div className="text-center">
              <div className="text-3xl font-bold text-red-400">{data.contradictions}</div>
              <div className="text-gray-500 text-xs mt-1">Contradictions</div>
            </div>
          </div>
        </div>
      )}

      {/* Unresolved contradictions */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <XCircle className="w-4 h-4 text-red-400" />
          <h2 className="font-semibold">Unresolved Contradictions</h2>
        </div>
        {data.unresolved_contradictions.length === 0 ? (
          <div className="text-center py-6">
            <CheckCircle className="w-8 h-8 text-emerald-500/30 mx-auto mb-2" />
            <p className="text-gray-500 text-sm">No unresolved contradictions. All clear.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-800">
            {data.unresolved_contradictions.map((c) => (
              <div key={c.case_id} className="flex items-center justify-between py-3">
                <div>
                  <Link
                    href={`/dashboard/cases/${c.case_id}/qa`}
                    className="text-sm font-medium text-white hover:text-cyan-400 transition-colors"
                  >
                    {c.case_reference}
                  </Link>
                  <div className="text-gray-500 text-xs mt-0.5">
                    {new Date(c.comparison_date).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-red-500/15 text-red-400">
                    {c.unresolved_count} unresolved
                  </span>
                  <Link
                    href={`/dashboard/cases/${c.case_id}/qa`}
                    className="px-3 py-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300 border border-cyan-500/30 hover:border-cyan-500/50 rounded-lg transition-colors"
                  >
                    Review
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
