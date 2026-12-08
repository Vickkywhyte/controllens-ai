'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Briefcase, Plus, Loader2, ChevronDown, Upload, FileText, X, Send, ClipboardCheck } from 'lucide-react';
import type { Case, CaseEvidence, CaseStatus } from '@/types';

const decisionColors: Record<string, string> = {
  Approve: 'bg-emerald-500/15 text-emerald-400',
  Reject: 'bg-red-500/15 text-red-400',
  Escalate: 'bg-amber-500/15 text-amber-400',
  COMPLIANT: 'bg-emerald-500/15 text-emerald-400',
  NON_COMPLIANT: 'bg-red-500/15 text-red-400',
  REQUIRES_REVIEW: 'bg-amber-500/15 text-amber-400',
};

const statusColors: Record<CaseStatus, string> = {
  DRAFT: 'bg-gray-500/15 text-gray-400',
  SUBMITTED: 'bg-blue-500/15 text-blue-400',
  UNDER_REVIEW: 'bg-amber-500/15 text-amber-400',
  COMPLETED: 'bg-emerald-500/15 text-emerald-400',
};

function decisionBadge(decision: string | null) {
  if (!decision) return 'bg-gray-500/15 text-gray-400';
  return decisionColors[decision] ?? 'bg-gray-500/15 text-gray-400';
}

interface FormState {
  case_reference: string;
  evidence: string;
  analyst_name: string;
  decision: string;
  policy_category: string;
  investigation_narrative: string;
  risk_assessment: string;
  decision_rationale: string;
}

const emptyForm: FormState = {
  case_reference: '',
  evidence: '',
  analyst_name: '',
  decision: '',
  policy_category: 'Auto',
  investigation_narrative: '',
  risk_assessment: '',
  decision_rationale: '',
};

export default function CasesPage() {
  const router = useRouter();
  const [cases, setCases] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [categories, setCategories] = useState<string[]>([]);

  const [draftCaseId, setDraftCaseId] = useState<string | null>(null);
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [uploadedEvidence, setUploadedEvidence] = useState<CaseEvidence[]>([]);
  const [draftSubmitted, setDraftSubmitted] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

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

  async function fetchCategories() {
    try {
      const res = await fetch('/api/policies');
      const data = await res.json();
      const policies = data.policies ?? [];
      const unique = Array.from(new Set(policies.map((p: { category: string }) => p.category))) as string[];
      setCategories(unique.sort());
    } catch { /* non-critical */ }
  }

  useEffect(() => { fetchCases(); fetchCategories(); }, []);

  function resetForm() {
    setForm(emptyForm);
    setDraftCaseId(null);
    setEvidenceFiles([]);
    setUploadedEvidence([]);
    setDraftSubmitted(false);
    setShowForm(false);
    setError('');
  }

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
      setDraftCaseId(data.case.id);
    } catch {
      setError('Failed to create case. Please try again.');
    } finally {
      setCreating(false);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files;
    if (!selected) return;
    const newFiles = Array.from(selected).filter(
      (f) => f.type === 'application/pdf' && f.size <= 10 * 1024 * 1024
    );
    setEvidenceFiles((prev) => [...prev, ...newFiles]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function removeFile(index: number) {
    setEvidenceFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleUploadEvidence() {
    if (!draftCaseId || evidenceFiles.length === 0) return;
    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      for (const file of evidenceFiles) {
        formData.append('files', file);
      }
      const res = await fetch(`/api/cases/${draftCaseId}/evidence`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed to upload evidence'); return; }
      setUploadedEvidence((prev) => [...prev, ...data.evidence]);
      setEvidenceFiles([]);
    } catch {
      setError('Failed to upload evidence. Please try again.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmitCase() {
    if (!draftCaseId) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/cases/${draftCaseId}/submit`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed to submit case'); return; }
      setDraftSubmitted(true);
      setCases((prev) =>
        prev.map((c) => (c.id === draftCaseId ? { ...c, status: 'SUBMITTED' as CaseStatus } : c))
      );
    } catch {
      setError('Failed to submit case. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const isLocked = draftSubmitted;

  return (
    <div>
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Cases</h1>
          <p className="text-gray-400 mt-1 text-sm">Log compliance cases for AI analysis</p>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-white font-medium rounded-lg transition-colors text-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            New case
          </button>
        )}
      </div>

      {/* New case intake workspace */}
      {showForm && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-lg">
              {draftCaseId ? (draftSubmitted ? 'Case submitted' : 'Draft case — add evidence & submit') : 'Log a new case'}
            </h2>
            {draftSubmitted && (
              <span className="px-3 py-1 rounded-full text-xs font-medium bg-blue-500/15 text-blue-400">
                SUBMITTED
              </span>
            )}
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>
          )}

          {/* Step 1: Create the case */}
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1.5">Case reference</label>
                <input
                  type="text"
                  required
                  disabled={!!draftCaseId}
                  value={form.case_reference}
                  onChange={(e) => setForm({ ...form, case_reference: e.target.value })}
                  className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm disabled:opacity-50"
                  placeholder="e.g. KYC-2024-0042"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1.5">Analyst name <span className="text-gray-500">(optional)</span></label>
                <input
                  type="text"
                  disabled={!!draftCaseId}
                  value={form.analyst_name}
                  onChange={(e) => setForm({ ...form, analyst_name: e.target.value })}
                  className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm disabled:opacity-50"
                  placeholder="e.g. Jane Smith"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1.5">Decision</label>
                <div className="relative">
                  <select
                    required
                    disabled={!!draftCaseId}
                    value={form.decision}
                    onChange={(e) => setForm({ ...form, decision: e.target.value })}
                    className="w-full appearance-none px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-emerald-500 transition-colors text-sm pr-8 disabled:opacity-50"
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
                <label className="block text-sm font-medium text-gray-300 mb-1.5">Policy framework</label>
                <div className="relative">
                  <select
                    disabled={!!draftCaseId}
                    value={form.policy_category}
                    onChange={(e) => setForm({ ...form, policy_category: e.target.value })}
                    className="w-full appearance-none px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-emerald-500 transition-colors text-sm pr-8 disabled:opacity-50"
                  >
                    <option value="Auto">Auto-detect (Recommended)</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Evidence / description</label>
              <textarea
                required
                rows={3}
                disabled={!!draftCaseId}
                value={form.evidence}
                onChange={(e) => setForm({ ...form, evidence: e.target.value })}
                className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm resize-none disabled:opacity-50"
                placeholder="Describe the compliance situation and any supporting evidence…"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Investigation narrative <span className="text-gray-500">(optional)</span></label>
              <textarea
                rows={3}
                disabled={!!draftCaseId}
                value={form.investigation_narrative}
                onChange={(e) => setForm({ ...form, investigation_narrative: e.target.value })}
                className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm resize-none disabled:opacity-50"
                placeholder="Detail the investigation steps taken, findings, and methodology…"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1.5">Risk assessment <span className="text-gray-500">(optional)</span></label>
                <textarea
                  rows={3}
                  disabled={!!draftCaseId}
                  value={form.risk_assessment}
                  onChange={(e) => setForm({ ...form, risk_assessment: e.target.value })}
                  className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm resize-none disabled:opacity-50"
                  placeholder="Assess the risk level, potential impact, and likelihood…"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1.5">Decision rationale <span className="text-gray-500">(optional)</span></label>
                <textarea
                  rows={3}
                  disabled={!!draftCaseId}
                  value={form.decision_rationale}
                  onChange={(e) => setForm({ ...form, decision_rationale: e.target.value })}
                  className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm resize-none disabled:opacity-50"
                  placeholder="Explain the reasoning behind your decision…"
                />
              </div>
            </div>

            {/* Create button — only shown before the case is created */}
            {!draftCaseId && (
              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={creating}
                  className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white font-medium rounded-lg transition-colors text-sm"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  {creating ? 'Creating…' : 'Create draft case'}
                </button>
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-5 py-2.5 border border-gray-700 text-gray-300 hover:text-white rounded-lg transition-colors text-sm"
                >
                  Cancel
                </button>
              </div>
            )}
          </form>

          {/* Step 2: Evidence upload — shown after case is created */}
          {draftCaseId && !isLocked && (
            <div className="mt-6 pt-6 border-t border-gray-800">
              <h3 className="text-sm font-medium text-gray-300 mb-3">Supporting evidence (PDF uploads)</h3>

              {/* Uploaded files list */}
              {uploadedEvidence.length > 0 && (
                <div className="mb-3 space-y-2">
                  {uploadedEvidence.map((ev) => (
                    <div key={ev.id} className="flex items-center gap-3 px-3 py-2 bg-gray-800 rounded-lg text-sm">
                      <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span className="text-gray-300 truncate">{ev.filename}</span>
                      <span className="text-gray-500 text-xs ml-auto">{(ev.file_size / 1024).toFixed(0)} KB</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Pending files */}
              {evidenceFiles.length > 0 && (
                <div className="mb-3 space-y-2">
                  {evidenceFiles.map((f, i) => (
                    <div key={i} className="flex items-center gap-3 px-3 py-2 bg-gray-800/50 border border-gray-700 border-dashed rounded-lg text-sm">
                      <FileText className="w-4 h-4 text-gray-400 shrink-0" />
                      <span className="text-gray-400 truncate">{f.name}</span>
                      <span className="text-gray-500 text-xs ml-auto">{(f.size / 1024).toFixed(0)} KB</span>
                      <button onClick={() => removeFile(i)} className="text-gray-500 hover:text-red-400 transition-colors">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf"
                  multiple
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2 border border-gray-700 text-gray-300 hover:text-white hover:border-gray-600 rounded-lg transition-colors text-sm"
                >
                  <Upload className="w-4 h-4" />
                  Select PDFs
                </button>
                {evidenceFiles.length > 0 && (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={handleUploadEvidence}
                    className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-lg transition-colors text-sm"
                  >
                    {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
                    {uploading ? 'Uploading…' : `Upload ${evidenceFiles.length} file(s)`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Step 3: Submit button — shown after case is created, before submission */}
          {draftCaseId && !isLocked && (
            <div className="mt-6 pt-6 border-t border-gray-800 flex items-center gap-3">
              <button
                type="button"
                disabled={submitting || evidenceFiles.length > 0}
                onClick={handleSubmitCase}
                className="flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold rounded-lg transition-colors text-sm"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <Send className="w-4 h-4" />
                {submitting ? 'Submitting…' : 'Submit case for review'}
              </button>
              {evidenceFiles.length > 0 && (
                <span className="text-amber-400 text-xs">Upload pending files before submitting</span>
              )}
              <button
                type="button"
                onClick={resetForm}
                className="ml-auto px-5 py-2.5 border border-gray-700 text-gray-300 hover:text-white rounded-lg transition-colors text-sm"
              >
                Done
              </button>
            </div>
          )}

          {/* Post-submit state */}
          {isLocked && (
            <div className="mt-6 pt-6 border-t border-gray-800">
              <div className="flex items-center gap-3 p-4 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                <Send className="w-5 h-5 text-blue-400 shrink-0" />
                <div>
                  <p className="text-blue-400 font-medium text-sm">Case submitted for review</p>
                  <p className="text-gray-400 text-xs mt-0.5">This case is now locked and queued for AI analysis. No further edits are allowed.</p>
                </div>
              </div>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-white font-medium rounded-lg transition-colors text-sm"
                >
                  Close & log another case
                </button>
              </div>
            </div>
          )}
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
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusColors[c.status]}`}>
                      {c.status}
                    </span>
                    {c.analyst_decision && (
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${decisionBadge(c.analyst_decision)}`}>
                        {c.analyst_decision}
                      </span>
                    )}
                  </div>
                  {c.analyst_name && (
                    <div className="text-gray-500 text-xs mt-0.5">Analyst: {c.analyst_name}</div>
                  )}
                  {c.policy_category && (
                    <div className="text-gray-500 text-xs mt-0.5">Framework: {c.policy_category}</div>
                  )}
                  <p className="text-gray-400 text-xs mt-1 line-clamp-2">{c.evidence}</p>
                  <div className="text-gray-600 text-xs mt-1">{new Date(c.created_at).toLocaleDateString()}</div>
                </div>
                {(c.status === 'SUBMITTED' || c.status === 'UNDER_REVIEW' || c.status === 'COMPLETED') && (
                  <button
                    onClick={() => router.push(`/dashboard/cases/${c.id}/qa`)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600/10 hover:bg-blue-600/20 text-blue-400 rounded-lg transition-colors text-xs font-medium shrink-0 mt-1"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    {c.status === 'SUBMITTED' ? 'Start QA' : 'View QA'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
