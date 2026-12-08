'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { FileText, Upload, Loader2, Trash2, RefreshCw, X, FolderOpen } from 'lucide-react';
import type { Policy } from '@/types';

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('AML Framework');
  const [files, setFiles] = useState<FileList | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const updateFileRef = useRef<HTMLInputElement>(null);
  const MAX_FILE_SIZE = 5 * 1024 * 1024;

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [updateFile, setUpdateFile] = useState<File | null>(null);
  const [updating, setUpdating] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<string, Policy[]>();
    for (const p of policies) {
      const cat = p.category || 'General';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(p);
    }
    return map;
  }, [policies]);

  async function fetchPolicies() {
    try {
      const res = await fetch('/api/policies');
      const data = await res.json();
      setPolicies(data.policies ?? []);
    } catch {
      setError('Failed to load policies');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchPolicies(); }, []);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!files || files.length === 0 || !name) return;
    for (let i = 0; i < files.length; i++) {
      if (files[i].size > MAX_FILE_SIZE) {
        setError(`${files[i].name} exceeds 5 MB limit`);
        return;
      }
    }
    setError('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('name', name);
      fd.append('category', category);
      for (let i = 0; i < files.length; i++) {
        fd.append('file', files[i]);
      }
      const res = await fetch('/api/policies', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Upload failed'); return; }
      const created = data.policies ?? (data.policy ? [data.policy] : []);
      setPolicies((prev) => [...created, ...prev]);
      setName('');
      setCategory('AML Framework');
      setFiles(null);
      if (fileRef.current) fileRef.current.value = '';
    } catch {
      setError('Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this policy document? This cannot be undone.')) return;
    setError('');
    setDeletingId(id);
    try {
      const res = await fetch('/api/policies', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Delete failed'); return; }
      setPolicies((prev) => prev.filter((p) => p.id !== id));
    } catch {
      setError('Delete failed. Please try again.');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!updatingId || !updateFile) return;
    if (updateFile.size > MAX_FILE_SIZE) {
      setError('File size exceeds 5 MB limit');
      return;
    }
    setError('');
    setUpdating(true);
    try {
      const fd = new FormData();
      fd.append('id', updatingId);
      fd.append('file', updateFile);
      const res = await fetch('/api/policies', { method: 'PUT', body: fd });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Update failed'); return; }
      setPolicies((prev) =>
        prev.map((p) => (p.id === updatingId ? data.policy : p))
      );
      setUpdatingId(null);
      setUpdateFile(null);
      if (updateFileRef.current) updateFileRef.current.value = '';
    } catch {
      setError('Update failed. Please try again.');
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Policies</h1>
        <p className="text-gray-400 mt-1 text-sm">Upload PDF compliance documents grouped by policy framework</p>
      </div>

      {/* Upload form */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 mb-6">
        <h2 className="font-semibold mb-4">Upload documents</h2>
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>
        )}
        <form onSubmit={handleUpload} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Document name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm"
                placeholder="e.g. AML Policy 2024"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Policy category / framework</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors text-sm"
                placeholder="e.g. AML Framework"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1.5">PDF files <span className="text-gray-500">(select multiple)</span></label>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf"
              multiple
              required
              onChange={(e) => setFiles(e.target.files)}
              className="w-full text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-emerald-500/15 file:text-emerald-400 hover:file:bg-emerald-500/25 cursor-pointer"
            />
            {files && files.length > 1 && (
              <p className="text-gray-500 text-xs mt-1.5">{files.length} files selected</p>
            )}
          </div>
          <button
            type="submit"
            disabled={uploading || !files || files.length === 0 || !name}
            className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors text-sm"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {uploading ? 'Uploading…' : files && files.length > 1 ? `Upload ${files.length} files` : 'Upload policy'}
          </button>
        </form>
      </div>

      {/* Policy list grouped by category */}
      <div className="space-y-4">
        {loading ? (
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-gray-500" />
          </div>
        ) : policies.length === 0 ? (
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center text-gray-500 text-sm">
            No policies yet — upload your first PDF above.
          </div>
        ) : (
          Array.from(grouped.entries()).map(([cat, docs]) => (
            <div key={cat} className="bg-gray-900 border border-gray-800 rounded-xl">
              <div className="px-6 py-4 border-b border-gray-800 flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-amber-400" />
                <h2 className="font-semibold text-sm">{cat}</h2>
                <span className="text-gray-500 text-xs ml-1">({docs.length} {docs.length === 1 ? 'document' : 'documents'})</span>
              </div>
              <ul className="divide-y divide-gray-800">
                {docs.map((p) => (
                  <li key={p.id}>
                    <div className="flex items-center gap-4 px-6 py-3.5">
                      <div className="p-2 bg-cyan-500/10 rounded-lg">
                        <FileText className="w-4 h-4 text-cyan-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm truncate">{p.title}</span>
                          {p.version > 1 && (
                            <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-cyan-500/10 text-cyan-400">
                              v{p.version}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          {p.filename && (
                            <span className="text-gray-500 text-xs truncate max-w-48">{p.filename}</span>
                          )}
                          <span className="text-gray-600 text-xs">{new Date(p.created_at).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => { setUpdatingId(updatingId === p.id ? null : p.id); setUpdateFile(null); }}
                          className="p-2 text-gray-500 hover:text-cyan-400 hover:bg-cyan-500/10 rounded-lg transition-colors"
                          title="Update document"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(p.id)}
                          disabled={deletingId === p.id}
                          className="p-2 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors disabled:opacity-50"
                          title="Delete document"
                        >
                          {deletingId === p.id
                            ? <Loader2 className="w-4 h-4 animate-spin" />
                            : <Trash2 className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {/* Inline update form */}
                    {updatingId === p.id && (
                      <div className="px-6 pb-4">
                        <form onSubmit={handleUpdate} className="flex items-end gap-3 p-4 bg-gray-800/50 rounded-lg border border-gray-700">
                          <div className="flex-1 min-w-0">
                            <label className="block text-xs font-medium text-gray-400 mb-1.5">
                              Upload new PDF for &quot;{p.title}&quot;
                            </label>
                            <input
                              ref={updateFileRef}
                              type="file"
                              accept="application/pdf"
                              required
                              onChange={(e) => setUpdateFile(e.target.files?.[0] ?? null)}
                              className="w-full text-sm text-gray-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-cyan-500/15 file:text-cyan-400 hover:file:bg-cyan-500/25 cursor-pointer"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={updating || !updateFile}
                            className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors shrink-0"
                          >
                            {updating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                            {updating ? 'Updating…' : 'Update'}
                          </button>
                          <button
                            type="button"
                            onClick={() => { setUpdatingId(null); setUpdateFile(null); }}
                            className="p-2 text-gray-500 hover:text-white rounded-lg transition-colors shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </form>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
