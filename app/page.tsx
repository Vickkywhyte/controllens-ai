import Link from 'next/link';
import { ShieldCheck, Zap, FileSearch, BarChart3 } from 'lucide-react';

export default function HomePage() {
  return (
    <main className="min-h-screen bg-gray-950 text-gray-100">
      {/* Nav */}
      <nav className="border-b border-gray-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-emerald-400" />
          <span className="text-lg font-semibold tracking-tight">ControlLens</span>
        </div>
        <div className="flex gap-3">
          <Link
            href="/login"
            className="px-4 py-2 text-sm text-gray-300 hover:text-white transition-colors"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="px-4 py-2 text-sm bg-emerald-500 hover:bg-emerald-400 text-white rounded-lg transition-colors font-medium"
          >
            Get started
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="max-w-5xl mx-auto px-6 py-24 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm mb-8">
          <Zap className="w-3.5 h-3.5" />
          AI-Powered Compliance Intelligence
        </div>
        <h1 className="text-5xl md:text-6xl font-bold mb-6 leading-tight">
          Compliance decisions,{' '}
          <span className="bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
            made consistent
          </span>
        </h1>
        <p className="text-xl text-gray-400 max-w-2xl mx-auto mb-10">
          Upload your policy documents and let ControlLens analyze compliance cases against them — surfacing citations, discrepancies, and actionable recommendations.
        </p>
        <div className="flex gap-4 justify-center">
          <Link
            href="/register"
            className="px-6 py-3 bg-gradient-to-r from-emerald-500 to-cyan-500 text-white rounded-xl font-semibold hover:opacity-90 transition-opacity"
          >
            Start for free
          </Link>
          <Link
            href="/login"
            className="px-6 py-3 border border-gray-700 text-gray-300 rounded-xl font-semibold hover:border-gray-500 hover:text-white transition-colors"
          >
            Sign in
          </Link>
        </div>
      </section>

      {/* Features */}
      <section className="max-w-5xl mx-auto px-6 pb-24 grid md:grid-cols-3 gap-6">
        {[
          {
            icon: FileSearch,
            title: 'Policy Analysis',
            desc: 'Upload PDF policies and automatically extract their rules and requirements.',
          },
          {
            icon: ShieldCheck,
            title: 'Case Evaluation',
            desc: 'Log compliance cases and get instant AI-powered evaluations against your policies.',
          },
          {
            icon: BarChart3,
            title: 'Discrepancy Detection',
            desc: 'Identify gaps and inconsistencies between cases and your compliance framework.',
          },
        ].map(({ icon: Icon, title, desc }) => (
          <div
            key={title}
            className="p-6 rounded-2xl border border-gray-800 bg-gray-900/50 hover:border-emerald-500/30 transition-colors"
          >
            <Icon className="w-7 h-7 text-emerald-400 mb-4" />
            <h3 className="font-semibold text-lg mb-2">{title}</h3>
            <p className="text-gray-400 text-sm leading-relaxed">{desc}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
