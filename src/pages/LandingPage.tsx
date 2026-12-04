import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  LifeBuoy,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export function LandingPage() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-30">
        <div className="max-w-[1240px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Kestrel Support
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#architecture" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Architecture
            </a>
            <a href="#evaluation" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Evaluation
            </a>
            <a href="#roles" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Access Control
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Link
              to={user ? '/app' : '/login'}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Open Workspace' : 'Sign In'}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-[1240px] mx-auto px-6 py-16 lg:py-24">
        <div className="grid lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400 tracking-wide mb-3">
              Grounded RAG · Multi-Agent Routing · Human Escalation
            </p>
            <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.12] text-balance">
              Customer support grounded in your actual documentation.
            </h1>
            <p className="mt-5 text-base lg:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Upload PDF, DOCX, CSV, or text handbooks, route customer inquiries across specialized agents, cite exact source excerpts, and escalate edge cases to human specialists with full conversation context.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to={user ? '/app/chat' : '/login'}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap"
              >
                <span>{user ? 'Launch AI Assistant' : 'Start Support Workspace'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center px-5 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-medium transition-colors whitespace-nowrap"
              >
                Create Customer Account
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
              <img
                src="/src/assets/images/hero_support_console_1796294296369.jpg"
                alt="Enterprise customer operations engineer reviewing live support console"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Quantitative Proof Strip */}
        <div className="mt-14 pt-10 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-8">
          <div>
            <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
              6 Agents
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Router, Knowledge, Order, FAQ, Escalation, and Response nodes
            </div>
          </div>
          <div>
            <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
              4 Formats
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Direct text extraction for PDF, DOCX, CSV, and TXT files
            </div>
          </div>
          <div>
            <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
              5 Safe Tools
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Schema-validated lookups with zero raw SQL execution
            </div>
          </div>
          <div>
            <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
              Ragas Metrics
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Automated faithfulness, precision, recall, and hallucination scoring
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento Grid */}
      <section id="capabilities" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-16 lg:py-20">
        <div className="max-w-[1240px] mx-auto px-6">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Core Platform Capabilities
            </h2>
            <p className="mt-3 text-slate-600 dark:text-slate-300">
              Every answer passes through deterministic retrieval thresholds, typed tool validation, and confidence checks before reaching your customer.
            </p>
          </div>

          <div className="mt-10 grid md:grid-cols-3 gap-6">
            <div className="md:col-span-2 p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <div className="flex items-center gap-3 text-slate-900 dark:text-slate-100">
                <BookOpen className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-lg font-semibold">01. Hybrid Vector Retrieval Pipeline</h3>
              </div>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                Documents are parsed, cleaned, and split with configurable chunk sizes and overlap. Gemini embeddings power cosine similarity retrieval combined with lexical keyword scoring and metadata filters, attaching numbered source citations directly to streamed replies.
              </p>
            </div>

            <div className="p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <div className="flex items-center gap-3 text-slate-900 dark:text-slate-100">
                <GitBranch className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-lg font-semibold">02. Multi-Agent Routing</h3>
              </div>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                A structured Router Agent classifies intent and dispatches to Knowledge, Order Support, FAQ, or Escalation agents with full execution trace visibility.
              </p>
            </div>

            <div className="p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <div className="flex items-center gap-3 text-slate-900 dark:text-slate-100">
                <LifeBuoy className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-lg font-semibold">03. Human Handoff Desk</h3>
              </div>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                When similarity scores fall below threshold or customers request a specialist, tickets are created automatically and synced to the live agent queue.
              </p>
            </div>

            <div id="evaluation" className="md:col-span-2 p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <div className="flex items-center gap-3 text-slate-900 dark:text-slate-100">
                <FlaskConical className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-lg font-semibold">04. Automated RAG Evaluation Suite</h3>
              </div>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                Benchmark your knowledge base and prompt changes against a curated golden dataset. Track answer correctness, relevance, faithfulness, retrieval precision/recall, hallucination rate, latency, and estimated token cost across runs.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Architecture & Roles */}
      <section id="architecture" className="max-w-[1240px] mx-auto px-6 py-16 lg:py-20">
        <div className="grid lg:grid-cols-2 gap-12">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight">
              RAG & Agent Execution Flow
            </h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              Every customer message progresses through an auditable state pipeline with real-time Server-Sent Events streaming.
            </p>
            <ol className="mt-6 space-y-4">
              {[
                ['Query & Memory Normalization', 'Rewrites follow-up pronouns using short-term conversation context.'],
                ['Intent Classification & Tool Routing', 'Routes to Order DB lookup, FAQ search, Vector RAG, or Escalation.'],
                ['Confidence Gate & Escalation', 'Detects missing coverage and opens an assigned ticket when evidence is insufficient.'],
                ['Grounded Streaming Synthesis', 'Streams Markdown responses with bracketed source citations and trace metadata.'],
              ].map(([title, desc], idx) => (
                <li key={title} className="flex gap-4 items-start">
                  <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 pt-1 tabular-nums">
                    0{idx + 1}
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">{desc}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div id="roles">
            <h2 className="font-display text-2xl font-bold tracking-tight">
              Role-Based Access Control
            </h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              Organization-scoped data isolation and server-enforced JWT permissions across three workspace roles.
            </p>
            <div className="mt-6 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
              {[
                {
                  role: 'Administrator',
                  perms: 'Manage knowledge documents, configure chunking & thresholds, run LLM evaluations, manage users, inspect analytics.',
                },
                {
                  role: 'Support Agent',
                  perms: 'Triage escalated tickets, reply inside linked customer conversations, update resolution statuses, inspect logs.',
                },
                {
                  role: 'Customer',
                  perms: 'Chat with the AI assistant, review personal conversation history, submit feedback, and track open support tickets.',
                },
              ].map((item) => (
                <div key={item.role} className="p-5 flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <span>{item.role}</span>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{item.perms}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-[1240px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500 dark:text-slate-400">
          <div className="font-display font-semibold text-slate-900 dark:text-slate-100">
            Kestrel Support
          </div>
          <div className="flex items-center gap-6">
            <Link to="/login" className="hover:text-slate-900 dark:hover:text-slate-100">
              Sign In
            </Link>
            <Link to="/register" className="hover:text-slate-900 dark:hover:text-slate-100">
              Register
            </Link>
            <Link to="/app" className="hover:text-slate-900 dark:hover:text-slate-100">
              Dashboard
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
