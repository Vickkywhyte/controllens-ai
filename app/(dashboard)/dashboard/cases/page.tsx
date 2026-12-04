'use client';

import { useState, useEffect } from 'react';
import { Briefcase, Plus, Loader2, ChevronDown } from 'lucide-react';
import type { Case } from '@/types';

const decisionColors: Record<string, string> = {
  Approve: 'bg-emerald-500/15 text-emerald-400',
  Reject: 'bg-red-500/15 text-red-400',
  Escalate: 'bg-amber-500/15 text-amber-400',
  COMPLIANT: 'bg-emerald-500/15 text-emerald-400',
  NON_COMPLIANT: 'bg-red-500/15 text-red-400',
  REQUIRES_REVIEW: 'bg-amber-500/15 text-amber-400',
};

function decisionBadge(decision: string | null) {
  if (!decision) return 'bg-gray-500/15 text-gray-400';
  return decisionColors[decision] ?? 'bg-gray-500/15 text-gray-400';
}

export default function CasesPage() {
  const [cases, setCases] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ case_reference: '', evidence: '', analyst_name: '', decision: '' });

  async function fetchCases() {
    try {
      const res = await fetch('/api/cases');
      const data = await res.json();
      setCases(data.cases ?? []);
    } catch {
      setError('Failed to load cases');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchCases(); }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      const res = await fetch('/api/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed to create case'); return; }
      setCases((prev) => [data.case, ...prev]);
      setForm({ case_reference: '', evidence: '', analyst_name: '', decision: '' });
      setShowForm(false);
    } catch {
      setError('Failed to create case. Please try again.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div>
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Cases</h1>
          <p className="text-gray-400 mt-1 text-sm">Log compliance cases for AI analysis</p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-white font-medium rounded-lg transition-colors text-sm shrink-0"
        >
          <Plus className="w-4 h-4" />
          New case
        </button>
      </div>

      {/* New case form */}
      {showForm && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 mb-6">
          <h2 className="font-semibold mb-4">Log a new case</h2>
          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>
          )}
          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Case reference</label>
              <input
                type="text"
                required
                value={form.case_reference}
                onChange={(e) => setForm({ ...form, case_reference: e.target.value })}
                className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm"
                placeholder="e.g. KYC-2024-0042"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Analyst name <span className="text-gray-500">(optional)</span></label>
              <input
                type="text"
                value={form.analyst_name}
                onChange={(e) => setForm({ ...form, analyst_name: e.target.value })}
                className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm"
                placeholder="e.g. Jane Smith"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Decision</label>
              <div className="relative">
                <select
                  required
                  value={form.decision}
                  onChange={(e) => setForm({ ...form, decision: e.target.value })}
                  className="w-full appearance-none px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-emerald-500 transition-colors text-sm pr-8"
                >
                  <option value="">— Select a decision —</option>
                  <option value="Approve">Approve</option>
                  <option value="Reject">Reject</option>
                  <option value="Escalate">Escalate</option>
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Evidence / description</label>
              <textarea
                required
                rows={4}
                value={form.evidence}
                onChange={(e) => setForm({ ...form, evidence: e.target.value })}
                className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm resize-none"
                placeholder="Describe the compliance situation and any supporting evidence…"
              />
            </div>
            <div className="flex gap-3">
              <button
                type="submit"
                disabled={creating}
                className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white font-medium rounded-lg transition-colors text-sm"
              >
                {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                {creating ? 'Creating…' : 'Create case'}
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-5 py-2.5 border border-gray-700 text-gray-300 hover:text-white rounded-lg transition-colors text-sm"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cases list */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl">
        <div className="px-6 py-4 border-b border-gray-800">
          <h2 className="font-semibold">All cases ({cases.length})</h2>
        </div>
        {loading ? (
          <div className="p-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-gray-500" />
          </div>
        ) : cases.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-sm">No cases yet — click &quot;New case&quot; to log one.</div>
        ) : (
          <ul className="divide-y divide-gray-800">
            {cases.map((c) => (
              <li key={c.id} className="flex items-start gap-4 px-6 py-4">
                <div className="p-2 bg-purple-500/10 rounded-lg mt-0.5">
                  <Briefcase className="w-4 h-4 text-purple-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm">{c.case_reference}</span>
                    {c.decision ? (
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${decisionBadge(c.decision)}`}>
                        {c.decision}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-gray-500/15 text-gray-400">
                        pending
                      </span>
                    )}
                  </div>
                  {c.analyst_name && (
                    <div className="text-gray-500 text-xs mt-0.5">Analyst: {c.analyst_name}</div>
                  )}
                  <p className="text-gray-400 text-xs mt-1 line-clamp-2">{c.evidence}</p>
                  <div className="text-gray-600 text-xs mt-1">{new Date(c.created_at).toLocaleDateString()}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
