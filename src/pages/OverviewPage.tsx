import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, FlaskConical, LifeBuoy, MessageSquare } from 'lucide-react';
import { StatusText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { AnalyticsOverview, ConversationSummary, SupportTicket } from '../types';

export function OverviewPage() {
  const { user } = useAuth();
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/analytics/overview'),
      api.get('/conversations'),
      api.get('/tickets'),
    ])
      .then(([ovRes, convRes, tktRes]) => {
        if (!active) return;
        setOverview(ovRes.data);
        setConversations((convRes.data.conversations || []).slice(0, 5));
        setTickets((tktRes.data.tickets || []).slice(0, 5));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            Welcome back, {user?.name}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Role: {user?.role} · Grounded RAG & multi-agent support operations
          </p>
        </div>
        <Link
          to="/app/chat"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap self-start"
        >
          <MessageSquare className="w-4 h-4" />
          <span>New AI Conversation</span>
        </Link>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Conversations
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {overview?.totalConversations ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {overview?.aiResolvedConversations ?? 0} AI-handled
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Open Support Tickets
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {overview?.openTickets ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {overview?.escalatedConversations ?? 0} escalated threads
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Indexed Knowledge Base
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {overview?.indexedDocuments ?? 0} docs
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {overview?.indexedChunks ?? 0} vector chunks
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Avg AI Response Time
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {overview?.avgResponseTimeMs ? `${overview.avgResponseTimeMs} ms` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            CSAT: {overview?.customerSatisfactionPct !== null && overview?.customerSatisfactionPct !== undefined ? `${overview.customerSatisfactionPct}%` : 'No ratings yet'}
          </div>
        </div>
      </div>

      {/* Quick Actions for Admin / Agent / Customer */}
      <div className="grid md:grid-cols-3 gap-4">
        <Link
          to="/app/chat"
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors flex items-start justify-between gap-4"
        >
          <div>
            <MessageSquare className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <div className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Test Grounded AI Chat
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Ask about SLA credits, API rate limits, or order ORD-1042 with live citations.
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
        </Link>

        {user?.role !== 'CUSTOMER' ? (
          <Link
            to="/app/knowledge"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors flex items-start justify-between gap-4"
          >
            <div>
              <BookOpen className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Manage Knowledge Base
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Upload PDF, DOCX, CSV, or TXT documents and inspect vector chunks.
              </p>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
          </Link>
        ) : (
          <Link
            to="/app/tickets"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors flex items-start justify-between gap-4"
          >
            <div>
              <LifeBuoy className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Submit Support Ticket
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Track escalated issues and reply directly to assigned human agents.
              </p>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
          </Link>
        )}

        {user?.role === 'ADMIN' ? (
          <Link
            to="/app/evaluation"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors flex items-start justify-between gap-4"
          >
            <div>
              <FlaskConical className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Run LLM Evaluation
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Measure faithfulness, correctness, precision, recall, and hallucination rate.
              </p>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
          </Link>
        ) : (
          <Link
            to="/app/conversations"
            className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors flex items-start justify-between gap-4"
          >
            <div>
              <LifeBuoy className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Review Conversation History
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Inspect past transcripts, summaries, and agent resolution outcomes.
              </p>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
          </Link>
        )}
      </div>

      {/* Recent Conversations & Tickets */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold">Recent Conversations</h3>
            <Link to="/app/conversations" className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
              View all
            </Link>
          </div>
          {conversations.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No conversations recorded yet. Start a chat with the AI Assistant.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {conversations.map((c) => (
                <Link
                  key={c.id}
                  to={`/app/chat?conversation=${c.id}`}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {c.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {c.customerName} · {c.messageCount || 0} messages
                    </div>
                  </div>
                  <StatusText status={c.status} />
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold">Recent Support Tickets</h3>
            <Link to="/app/tickets" className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
              Open queue
            </Link>
          </div>
          {tickets.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No support tickets have been escalated yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {tickets.map((t) => (
                <Link
                  key={t.id}
                  to="/app/tickets"
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {t.subject}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {t.priority} · {t.assignedAgentName || 'Unassigned'}
                    </div>
                  </div>
                  <StatusText status={t.status} />
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
