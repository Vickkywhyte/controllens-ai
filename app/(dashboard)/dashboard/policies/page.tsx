'use client';

import { useState, useEffect, useRef } from 'react';
import { FileText, Upload, Loader2 } from 'lucide-react';
import type { Policy } from '@/types';

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const MAX_FILE_SIZE = 5 * 1024 * 1024;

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
    if (!file || !name) return;
    if (file.size > MAX_FILE_SIZE) {
      setError('File size exceeds 5 MB limit');
      return;
    }
    setError('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', name);
      const res = await fetch('/api/policies', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Upload failed'); return; }
      setPolicies((prev) => [data.policy, ...prev]);
      setName('');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
    } catch {
      setError('Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Policies</h1>
        <p className="text-gray-400 mt-1 text-sm">Upload PDF compliance documents to build your policy library</p>
      </div>

      {/* Upload form */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 mb-6">
        <h2 className="font-semibold mb-4">Upload a policy</h2>
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>
        )}
        <form onSubmit={handleUpload} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1.5">Policy name</label>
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
            <label className="block text-sm font-medium text-gray-300 mb-1.5">PDF file</label>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-emerald-500/15 file:text-emerald-400 hover:file:bg-emerald-500/25 cursor-pointer"
            />
          </div>
          <button
            type="submit"
            disabled={uploading || !file || !name}
            className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors text-sm"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {uploading ? 'Uploading…' : 'Upload policy'}
          </button>
        </form>
      </div>

      {/* Policy list */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl">
        <div className="px-6 py-4 border-b border-gray-800">
          <h2 className="font-semibold">Your policies ({policies.length})</h2>
        </div>
        {loading ? (
          <div className="p-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-gray-500" />
          </div>
        ) : policies.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-sm">No policies yet — upload your first PDF above.</div>
        ) : (
          <ul className="divide-y divide-gray-800">
            {policies.map((p) => (
              <li key={p.id} className="flex items-center gap-4 px-6 py-4">
                <div className="p-2 bg-cyan-500/10 rounded-lg">
                  <FileText className="w-4 h-4 text-cyan-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-sm truncate">{p.title}</div>
                  <div className="text-gray-500 text-xs mt-0.5">{new Date(p.created_at).toLocaleDateString()}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
