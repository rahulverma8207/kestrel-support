import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Loader2, Play } from 'lucide-react';
import { api } from '../services/api';
import { EvalResultRow, EvalRun } from '../types';

export function EvaluationPage() {
  const [dataset, setDataset] = useState<any[]>([]);
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [activeRun, setActiveRun] = useState<EvalRun | null>(null);
  const [results, setResults] = useState<EvalResultRow[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  const loadRuns = useCallback(async () => {
    const [dsRes, runsRes] = await Promise.all([
      api.get('/evaluation/dataset'),
      api.get('/evaluation/runs'),
    ]);
    setDataset(dsRes.data.dataset || []);
    const runList = (runsRes.data.runs || []) as EvalRun[];
    setRuns(runList);
    if (runList.length > 0 && !activeRun) {
      const detailRes = await api.get(`/evaluation/runs/${runList[0].id}`);
      setActiveRun(detailRes.data.run);
      setResults(detailRes.data.results || []);
    }
  }, [activeRun]);

  useEffect(() => {
    loadRuns().catch(() => {});
  }, [loadRuns]);

  const handleSelectRun = async (runId: string) => {
    const res = await api.get(`/evaluation/runs/${runId}`);
    setActiveRun(res.data.run);
    setResults(res.data.results || []);
  };

  const handleRunEvaluation = async () => {
    setError('');
    setRunning(true);
    try {
      const res = await api.post('/evaluation/run');
      setActiveRun(res.data.run);
      setResults(res.data.results || []);
      const runsRes = await api.get('/evaluation/runs');
      setRuns(runsRes.data.runs || []);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Evaluation run failed.');
    } finally {
      setRunning(false);
    }
  };

  const chartData = activeRun
    ? [
        { metric: 'Correctness', score: Math.round(activeRun.avg_correctness * 100) },
        { metric: 'Relevance', score: Math.round(activeRun.avg_relevance * 100) },
        { metric: 'Faithfulness', score: Math.round(activeRun.avg_faithfulness * 100) },
        { metric: 'Precision', score: Math.round(activeRun.avg_precision * 100) },
        { metric: 'Recall', score: Math.round(activeRun.avg_recall * 100) },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold">LLM Evaluation Suite</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Automated Ragas-style evaluation measuring faithfulness, correctness, retrieval precision/recall, hallucination rate, and API cost.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRunEvaluation}
          disabled={running}
          className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap self-start"
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          <span>{running ? 'Running 6-Case Benchmark...' : 'Run Automated Evaluation'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Aggregate Report */}
      {activeRun ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
            {[
              { label: 'Correctness', value: `${Math.round(activeRun.avg_correctness * 100)}%` },
              { label: 'Relevance', value: `${Math.round(activeRun.avg_relevance * 100)}%` },
              { label: 'Faithfulness', value: `${Math.round(activeRun.avg_faithfulness * 100)}%` },
              { label: 'Ret. Precision', value: `${Math.round(activeRun.avg_precision * 100)}%` },
              { label: 'Ret. Recall', value: `${Math.round(activeRun.avg_recall * 100)}%` },
              { label: 'Hallucination', value: `${Math.round(activeRun.hallucination_rate * 100)}%` },
              { label: 'Avg Latency', value: `${activeRun.avg_latency_ms} ms` },
              { label: 'Est. Cost', value: `$${activeRun.estimated_cost_usd.toFixed(5)}` },
            ].map((m) => (
              <div
                key={m.label}
                className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
                <div className="mt-1.5 font-mono tabular-nums text-lg font-semibold">
                  {m.value}
                </div>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold mb-4">
                Quality & Retrieval Benchmark (%)
              </h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                    <XAxis dataKey="metric" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="score" name="Score (%)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold mb-3">Evaluation Run History</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                {runs.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleSelectRun(r.id)}
                    className={`w-full text-left py-2.5 px-2 rounded transition-colors ${
                      activeRun.id === r.id
                        ? 'bg-slate-100 dark:bg-slate-800'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>{r.model_name}</span>
                      <span className="font-mono tabular-nums">
                        {Math.round(r.avg_faithfulness * 100)}% faithful
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                      {r.created_at.slice(0, 16)} · {r.total_tokens} tokens
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Per-Case Evaluation Results */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold">Case-by-Case Evaluation Audit</h3>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Question & Model Output</th>
                  <th className="py-3 px-4 font-medium text-right">Correct</th>
                  <th className="py-3 px-4 font-medium text-right">Faithful</th>
                  <th className="py-3 px-4 font-medium text-right">Precision</th>
                  <th className="py-3 px-4 font-medium text-right">Hallucinated</th>
                  <th className="py-3 px-4 font-medium text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {results.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="py-3 px-4 max-w-xl">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {row.question}
                      </div>
                      <div className="mt-1 text-slate-600 dark:text-slate-400 line-clamp-3">
                        {row.generated_answer}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {Math.round(row.correctness * 100)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {Math.round(row.faithfulness * 100)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {Math.round(row.precision_score * 100)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {row.hallucinated ? 'Yes' : 'No'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {row.latency_ms} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">Golden Evaluation Dataset ({dataset.length} test cases)</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Click "Run Automated Evaluation" above to benchmark your live RAG + Multi-Agent pipeline against these scenarios.
          </p>
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {dataset.map((d) => (
              <div key={d.id} className="py-3 text-xs">
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  [{d.category}] {d.question}
                </div>
                <div className="text-slate-500 mt-1">Expected: {d.expectedAnswer}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
