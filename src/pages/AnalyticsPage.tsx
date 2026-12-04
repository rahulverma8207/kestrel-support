import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import { AnalyticsOverview } from '../types';

export function AnalyticsPage() {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [dailyTrends, setDailyTrends] = useState<any[]>([]);
  const [agentStats, setAgentStats] = useState<any[]>([]);
  const [recentLogs, setRecentLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/analytics/overview'),
      api.get('/analytics/conversations'),
      api.get('/analytics/performance'),
    ])
      .then(([ov, conv, perf]) => {
        if (!active) return;
        setOverview(ov.data);
        setDailyTrends(conv.data.dailyTrends || []);
        setAgentStats(perf.data.agentStats || []);
        setRecentLogs(perf.data.recentLogs || []);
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
        <div className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="h-80 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold">Analytics</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Live operational metrics derived from stored conversations, feedback, tickets, and agent executions.
        </p>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        {[
          { label: 'Total Conversations', value: overview?.totalConversations ?? 0 },
          { label: 'Total Customers', value: overview?.totalCustomers ?? 0 },
          { label: 'AI-Resolved', value: overview?.aiResolvedConversations ?? 0 },
          { label: 'Escalated', value: overview?.escalatedConversations ?? 0 },
          {
            label: 'Avg Response Time',
            value: overview?.avgResponseTimeMs ? `${overview.avgResponseTimeMs} ms` : '—',
          },
          {
            label: 'Customer Satisfaction',
            value:
              overview?.customerSatisfactionPct !== null &&
              overview?.customerSatisfactionPct !== undefined
                ? `${overview.customerSatisfactionPct}%`
                : '—',
          },
        ].map((item) => (
          <div
            key={item.label}
            className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">{item.label}</div>
            <div className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-100">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold mb-4">
            Daily Conversation Trends
          </h3>
          {dailyTrends.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              Start chatting with the AI Assistant to populate daily trend telemetry.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="aiHandled"
                    name="AI Handled"
                    stroke="#2563eb"
                    fill="#2563eb"
                    fillOpacity={0.18}
                  />
                  <Area
                    type="monotone"
                    dataKey="escalated"
                    name="Escalated"
                    stroke="#d97706"
                    fill="#d97706"
                    fillOpacity={0.18}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold mb-4">
            Agent Node Invocations & Avg Latency (ms)
          </h3>
          {agentStats.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              No agent executions recorded yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={agentStats}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                  <XAxis dataKey="agentName" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="invocations" name="Invocations" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="avgLatencyMs" name="Avg Latency (ms)" fill="#0f172a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Top FAQs + Agent Logs */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold mb-3">
            Frequently Asked Topics
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(overview?.topFaqs || []).map((faq) => (
              <div key={faq.id} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {faq.question}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{faq.category}</div>
                </div>
                <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400 shrink-0">
                  {faq.hitCount}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold">Recent Agent Execution Logs</h3>
          </div>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-2.5 px-4 font-medium">Agent</th>
                <th className="py-2.5 px-4 font-medium">Action / Tool</th>
                <th className="py-2.5 px-4 font-medium">Outcome</th>
                <th className="py-2.5 px-4 font-medium text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {recentLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500">
                    No agent logs recorded yet.
                  </td>
                </tr>
              ) : (
                recentLogs.slice(0, 12).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-medium">{log.agentName}</td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                      {log.toolName || log.stepAction}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500 max-w-xs truncate">
                      {log.outputSummary}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {log.latencyMs} ms
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
