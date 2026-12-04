import { getCurrentUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { redirect } from 'next/navigation';
import { FileText, Briefcase, CheckCircle, AlertCircle } from 'lucide-react';

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [policyCount, caseCount, analyzedCount, flaggedCount] = await Promise.all([
    sql`SELECT COUNT(*) as count FROM policies WHERE user_id = ${user.userId}`,
    sql`SELECT COUNT(*) as count FROM cases WHERE user_id = ${user.userId}`,
    // "analyzed" = a decision has been recorded on the case
    sql`SELECT COUNT(*) as count FROM cases WHERE user_id = ${user.userId} AND decision IS NOT NULL`,
    // Count cases that have a non-null decision as a proxy for AI runs
    sql`SELECT COUNT(*) as count FROM analyses WHERE user_id = ${user.userId}`,
  ]);

  const stats = [
    {
      label: 'Policies Uploaded',
      value: policyCount[0].count,
      icon: FileText,
      color: 'text-cyan-400',
      bg: 'bg-cyan-500/10',
    },
    {
      label: 'Total Cases',
      value: caseCount[0].count,
      icon: Briefcase,
      color: 'text-purple-400',
      bg: 'bg-purple-500/10',
    },
    {
      label: 'Cases Decided',
      value: analyzedCount[0].count,
      icon: CheckCircle,
      color: 'text-emerald-400',
      bg: 'bg-emerald-500/10',
    },
    {
      label: 'AI Analyses Run',
      value: flaggedCount[0].count,
      icon: AlertCircle,
      color: 'text-amber-400',
      bg: 'bg-amber-500/10',
    },
  ];

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Overview</h1>
        <p className="text-gray-400 mt-1 text-sm">Your compliance platform at a glance</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {stats.map(({ label, value, icon: Icon, color, bg }) => (
          <div
            key={label}
            className="bg-gray-900 border border-gray-800 rounded-xl p-5"
          >
            <div className={`inline-flex p-2 rounded-lg ${bg} mb-3`}>
              <Icon className={`w-5 h-5 ${color}`} />
            </div>
            <div className="text-3xl font-bold">{value}</div>
            <div className="text-gray-400 text-sm mt-0.5">{label}</div>
          </div>
        ))}
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
        <h2 className="font-semibold mb-3">Getting started</h2>
        <ol className="space-y-2 text-sm text-gray-400">
          <li className="flex gap-2">
            <span className="text-emerald-400 font-medium shrink-0">1.</span>
            Go to <span className="text-white">Policies</span> and upload your compliance PDF documents.
          </li>
          <li className="flex gap-2">
            <span className="text-emerald-400 font-medium shrink-0">2.</span>
            Go to <span className="text-white">Cases</span> and log a compliance case with a reference and evidence.
          </li>
          <li className="flex gap-2">
            <span className="text-emerald-400 font-medium shrink-0">3.</span>
            Go to <span className="text-white">Analysis</span>, select a case, and run the AI analysis.
          </li>
        </ol>
      </div>
    </div>
  );
}
