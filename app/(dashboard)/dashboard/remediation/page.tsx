'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  CheckSquare,
  Plus,
  X,
  Clock,
  AlertTriangle,
  CheckCircle,
  Loader2,
  ClipboardCheck,
} from 'lucide-react';

interface RemediationAction {
  id: string;
  case_id: string;
  case_reference: string;
  comparison_item_id: string | null;
  description: string;
  root_cause: string | null;
  assigned_to: string;
  assignee_name: string;
  due_date: string | null;
  status: string;
  validation_notes: string | null;
  created_at: string;
  closed_at: string | null;
}

interface CaseOption {
  id: string;
  case_reference: string;
}

interface MemberOption {
  id: string;
  name: string;
}

const STATUS_COLUMNS = [
  { key: 'OPEN', label: 'Open', icon: AlertTriangle, color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/20' },
  { key: 'IN_PROGRESS', label: 'In Progress', icon: Clock, color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/20' },
  { key: 'PENDING_VALIDATION', label: 'Pending Validation', icon: ClipboardCheck, color: 'text-purple-400', bg: 'bg-purple-500/10 border-purple-500/20' },
  { key: 'COMPLETED', label: 'Completed', icon: CheckCircle, color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/20' },
  { key: 'OVERDUE', label: 'Overdue', icon: AlertTriangle, color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/20' },
];

export default function RemediationPage() {
  const [actions, setActions] = useState<RemediationAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');

  // Create form state
  const [formCaseId, setFormCaseId] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formRootCause, setFormRootCause] = useState('');
  const [formAssignedTo, setFormAssignedTo] = useState('');
  const [formDueDate, setFormDueDate] = useState('');

  // Validate modal state
  const [validateAction, setValidateAction] = useState<RemediationAction | null>(null);
  const [validationNotes, setValidationNotes] = useState('');
  const [validating, setValidating] = useState(false);

  // Status update state
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadActions = useCallback(async () => {
    try {
      const res = await fetch('/api/remediation');
      const data = await res.json();
      setActions(data.actions || []);
    } catch {
      console.error('Failed to load actions');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadFormData = useCallback(async () => {
    try {
      const casesRes = await fetch('/api/cases');
      const casesData = await casesRes.json();
      setCases((casesData.cases || []).map((c: { id: string; case_reference: string }) => ({
        id: c.id,
        case_reference: c.case_reference,
      })));
    } catch {
      console.error('Failed to load form data');
    }
  }, []);

  useEffect(() => {
    loadActions();
    loadFormData();
  }, [loadActions, loadFormData]);

  // Load org members when create modal opens
  useEffect(() => {
    if (showCreate && members.length === 0) {
      fetch('/api/cases')
        .then((r) => r.json())
        .then((data) => {
          const seen = new Set<string>();
          const memberList: MemberOption[] = [];
          for (const c of data.cases || []) {
            if (c.user_id && !seen.has(c.user_id)) {
              seen.add(c.user_id);
              memberList.push({ id: c.user_id, name: c.user_name || c.user_id });
            }
          }
          for (const a of actions) {
            if (a.assigned_to && !seen.has(a.assigned_to)) {
              seen.add(a.assigned_to);
              memberList.push({ id: a.assigned_to, name: a.assignee_name });
            }
          }
          setMembers(memberList);
        })
        .catch(() => {});
    }
  }, [showCreate, members.length, actions]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch('/api/remediation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          case_id: formCaseId,
          description: formDescription,
          root_cause: formRootCause || null,
          assigned_to: formAssignedTo,
          due_date: formDueDate || null,
        }),
      });
      if (res.ok) {
        setShowCreate(false);
        setFormCaseId('');
        setFormDescription('');
        setFormRootCause('');
        setFormAssignedTo('');
        setFormDueDate('');
        await loadActions();
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleStatusChange(actionId: string, newStatus: string) {
    setUpdatingId(actionId);
    try {
      await fetch(`/api/remediation/${actionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      await loadActions();
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleValidate() {
    if (!validateAction) return;
    setValidating(true);
    try {
      await fetch(`/api/remediation/${validateAction.id}/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ validation_notes: validationNotes }),
      });
      setValidateAction(null);
      setValidationNotes('');
      await loadActions();
    } finally {
      setValidating(false);
    }
  }

  function getNextStatuses(current: string): string[] {
    switch (current) {
      case 'OPEN': return ['IN_PROGRESS'];
      case 'IN_PROGRESS': return ['PENDING_VALIDATION', 'OPEN'];
      case 'PENDING_VALIDATION': return [];
      case 'COMPLETED': return [];
      case 'OVERDUE': return ['IN_PROGRESS'];
      default: return [];
    }
  }

  function formatDate(d: string | null) {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function isOverdue(action: RemediationAction) {
    if (!action.due_date || action.status === 'COMPLETED') return false;
    return new Date(action.due_date) < new Date();
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-gray-500" />
      </div>
    );
  }

  const grouped = STATUS_COLUMNS.map((col) => ({
    ...col,
    items: actions.filter((a) => a.status === col.key),
  }));

  return (
    <div className="max-w-[1400px] mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <CheckSquare className="w-5 h-5 text-emerald-400" />
            Remediation Actions
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            Track and manage follow-up actions from compliance findings
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex bg-gray-800 rounded-lg p-0.5">
            <button
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors ${
                viewMode === 'kanban' ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              Board
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors ${
                viewMode === 'table' ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              Table
            </button>
          </div>
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg text-sm transition-colors"
          >
            <Plus className="w-4 h-4" /> New Action
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-5 gap-3">
        {grouped.map((col) => {
          const Icon = col.icon;
          return (
            <div key={col.key} className={`border rounded-lg p-3 ${col.bg}`}>
              <div className="flex items-center gap-2">
                <Icon className={`w-4 h-4 ${col.color}`} />
                <span className="text-xs text-gray-400">{col.label}</span>
              </div>
              <p className={`text-2xl font-semibold mt-1 ${col.color}`}>{col.items.length}</p>
            </div>
          );
        })}
      </div>

      {/* Kanban View */}
      {viewMode === 'kanban' && (
        <div className="grid grid-cols-5 gap-4">
          {grouped.map((col) => {
            const Icon = col.icon;
            return (
              <div key={col.key} className="space-y-2">
                <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${col.bg}`}>
                  <Icon className={`w-4 h-4 ${col.color}`} />
                  <span className="text-sm font-medium">{col.label}</span>
                  <span className="text-xs text-gray-500 ml-auto">{col.items.length}</span>
                </div>
                <div className="space-y-2 min-h-[100px]">
                  {col.items.map((action) => (
                    <div
                      key={action.id}
                      className={`bg-gray-900 border border-gray-800 rounded-lg p-3 space-y-2 ${
                        isOverdue(action) ? 'border-red-500/40' : ''
                      }`}
                    >
                      <p className="text-sm font-medium line-clamp-2">{action.description}</p>
                      <Link
                        href={`/dashboard/cases/${action.case_id}/qa`}
                        className="text-xs text-emerald-400 hover:underline block"
                      >
                        {action.case_reference}
                      </Link>
                      <div className="flex items-center justify-between text-xs text-gray-500">
                        <span>{action.assignee_name}</span>
                        {action.due_date && (
                          <span className={isOverdue(action) ? 'text-red-400' : ''}>
                            {formatDate(action.due_date)}
                          </span>
                        )}
                      </div>

                      {/* Action buttons */}
                      <div className="flex gap-1 flex-wrap">
                        {action.status === 'PENDING_VALIDATION' && (
                          <button
                            onClick={() => { setValidateAction(action); setValidationNotes(''); }}
                            className="text-xs bg-purple-600/20 text-purple-400 px-2 py-1 rounded hover:bg-purple-600/30 transition-colors"
                          >
                            Validate & Close
                          </button>
                        )}
                        {getNextStatuses(action.status).map((next) => (
                          <button
                            key={next}
                            onClick={() => handleStatusChange(action.id, next)}
                            disabled={updatingId === action.id}
                            className="text-xs bg-gray-800 text-gray-300 px-2 py-1 rounded hover:bg-gray-700 transition-colors disabled:opacity-50"
                          >
                            {updatingId === action.id ? '...' : `→ ${next.replace(/_/g, ' ')}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {col.items.length === 0 && (
                    <div className="text-center text-xs text-gray-600 py-8">No items</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Table View */}
      {viewMode === 'table' && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-800/50 text-gray-400">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Description</th>
                <th className="text-left px-4 py-3 font-medium">Case</th>
                <th className="text-left px-4 py-3 font-medium">Assignee</th>
                <th className="text-left px-4 py-3 font-medium">Status</th>
                <th className="text-left px-4 py-3 font-medium">Due Date</th>
                <th className="text-left px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {actions.map((action) => {
                const col = STATUS_COLUMNS.find((c) => c.key === action.status);
                return (
                  <tr key={action.id} className={`hover:bg-gray-800/30 ${isOverdue(action) ? 'bg-red-500/5' : ''}`}>
                    <td className="px-4 py-3 max-w-xs">
                      <p className="truncate">{action.description}</p>
                      {action.root_cause && (
                        <p className="text-xs text-gray-500 truncate mt-0.5">Root cause: {action.root_cause}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/dashboard/cases/${action.case_id}/qa`} className="text-emerald-400 hover:underline">
                        {action.case_reference}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-gray-300">{action.assignee_name}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-0.5 rounded ${col?.bg || ''} ${col?.color || ''}`}>
                        {action.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className={`px-4 py-3 ${isOverdue(action) ? 'text-red-400' : 'text-gray-400'}`}>
                      {formatDate(action.due_date)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1 flex-wrap">
                        {action.status === 'PENDING_VALIDATION' && (
                          <button
                            onClick={() => { setValidateAction(action); setValidationNotes(''); }}
                            className="text-xs bg-purple-600/20 text-purple-400 px-2 py-1 rounded hover:bg-purple-600/30"
                          >
                            Validate
                          </button>
                        )}
                        {getNextStatuses(action.status).map((next) => (
                          <button
                            key={next}
                            onClick={() => handleStatusChange(action.id, next)}
                            disabled={updatingId === action.id}
                            className="text-xs bg-gray-800 text-gray-300 px-2 py-1 rounded hover:bg-gray-700 disabled:opacity-50"
                          >
                            {next.replace(/_/g, ' ')}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {actions.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-gray-500">
                    No remediation actions yet. Create one to track follow-up work.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between p-4 border-b border-gray-800">
              <h2 className="font-semibold">New Remediation Action</h2>
              <button onClick={() => setShowCreate(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-4 space-y-4">
              <div>
                <label className="text-sm text-gray-400 block mb-1">Case *</label>
                <select
                  value={formCaseId}
                  onChange={(e) => setFormCaseId(e.target.value)}
                  required
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Select a case...</option>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>{c.case_reference}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-sm text-gray-400 block mb-1">Description *</label>
                <textarea
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  required
                  rows={3}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm resize-none"
                  placeholder="Describe the remediation action..."
                />
              </div>
              <div>
                <label className="text-sm text-gray-400 block mb-1">Root Cause</label>
                <textarea
                  value={formRootCause}
                  onChange={(e) => setFormRootCause(e.target.value)}
                  rows={2}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm resize-none"
                  placeholder="What caused the issue?"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-sm text-gray-400 block mb-1">Assign To *</label>
                  <select
                    value={formAssignedTo}
                    onChange={(e) => setFormAssignedTo(e.target.value)}
                    required
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="">Select...</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-sm text-gray-400 block mb-1">Due Date</label>
                  <input
                    type="date"
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-sm text-gray-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg text-sm disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Action'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Validate Modal */}
      {validateAction && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-xl w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b border-gray-800">
              <h2 className="font-semibold">Validate & Close</h2>
              <button onClick={() => setValidateAction(null)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <div className="bg-gray-800/50 rounded-lg p-3">
                <p className="text-sm">{validateAction.description}</p>
                <p className="text-xs text-gray-500 mt-1">{validateAction.case_reference}</p>
              </div>
              <div>
                <label className="text-sm text-gray-400 block mb-1">Validation Notes</label>
                <textarea
                  value={validationNotes}
                  onChange={(e) => setValidationNotes(e.target.value)}
                  rows={3}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm resize-none"
                  placeholder="Notes on how the action was validated..."
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setValidateAction(null)}
                  className="px-4 py-2 text-sm text-gray-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={handleValidate}
                  disabled={validating}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg text-sm disabled:opacity-50"
                >
                  {validating ? 'Validating...' : 'Confirm & Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
