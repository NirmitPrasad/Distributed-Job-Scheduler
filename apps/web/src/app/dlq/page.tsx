"use client";

import { useState } from "react";
import useSWR, { mutate } from "swr";
import { apiFetch } from "@/lib/api";

const fetcher = (url: string) => apiFetch(url).then(res => res.json());

interface DLQEntry {
  id: string;
  jobId: string;
  queueId: string;
  projectId: string;
  lastError: string | null;
  attempts: number;
  deadAt: string;
  isRetried: boolean;
  payload?: Record<string, unknown> | null;
  aiSummary: string | null;
}

function AIInsightCell({ summary }: { summary: string }) {
  return (
    <div className="flex items-start gap-1.5 p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20">
      <span className="text-indigo-400 text-sm shrink-0 mt-0.5">✨</span>
      <p className="text-indigo-200/90 text-xs leading-relaxed">{summary}</p>
    </div>
  );
}

function DetailModal({ entry, onClose, onRetry, retrying }: {
  entry: DLQEntry;
  onClose: () => void;
  onRetry: (jobId: string) => void;
  retrying: string | null;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className="relative z-10 w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-[#0d1117] border border-white/10 rounded-2xl shadow-2xl shadow-black/60 flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-5 border-b border-white/10 sticky top-0 bg-[#0d1117] z-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-semibold uppercase tracking-widest text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full">Dead Letter</span>
            </div>
            <h3 className="text-base font-bold text-gray-100 font-mono break-all">{entry.jobId}</h3>
          </div>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-white transition-colors ml-4 shrink-0 mt-1 text-xl leading-none"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-5">

          {/* Error */}
          <section>
            <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-1.5 font-semibold">Error</p>
            <div className="bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-3">
              <p className="text-red-300 text-sm font-medium">{entry.lastError || "Unknown error"}</p>
            </div>
          </section>

          {/* AI Insight */}
          {entry.aiSummary && (
            <section>
              <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-1.5 font-semibold">AI Root-Cause Analysis</p>
              <div className="bg-indigo-500/10 border border-indigo-500/20 rounded-lg px-4 py-3 flex items-start gap-2">
                <span className="text-indigo-400 text-base shrink-0">✨</span>
                <p className="text-indigo-200/90 text-sm leading-relaxed">{entry.aiSummary}</p>
              </div>
            </section>
          )}

          {/* Meta grid */}
          <section>
            <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-1.5 font-semibold">Details</p>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Attempts", value: `${entry.attempts} / 3` },
                { label: "Dead At", value: new Date(entry.deadAt).toLocaleString() },
                { label: "Queue ID", value: entry.queueId, mono: true },
                { label: "Project ID", value: entry.projectId, mono: true },
                { label: "Status", value: entry.isRetried ? "Retried" : "Pending" },
              ].map(({ label, value, mono }) => (
                <div key={label} className="bg-white/[0.03] border border-white/10 rounded-lg px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-0.5">{label}</p>
                  <p className={`text-gray-200 text-xs font-semibold break-all ${mono ? "font-mono" : ""}`}>{value}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Payload */}
          {entry.payload && Object.keys(entry.payload).length > 0 && (
            <section>
              <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-1.5 font-semibold">Payload</p>
              <pre className="bg-white/[0.03] border border-white/10 rounded-lg px-4 py-3 text-xs text-gray-300 font-mono overflow-x-auto whitespace-pre-wrap break-all">
                {JSON.stringify(entry.payload, null, 2)}
              </pre>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 flex justify-end gap-3 sticky bottom-0 bg-[#0d1117]">
          <button
            onClick={onClose}
            className="text-sm text-gray-400 hover:text-white transition-colors px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10"
          >
            Close
          </button>
          {!entry.isRetried && (
            <button
              onClick={() => { onRetry(entry.jobId); onClose(); }}
              disabled={retrying === entry.jobId}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-4 py-2 rounded-lg transition-colors shadow-lg shadow-indigo-600/20 border border-indigo-500/50"
            >
              {retrying === entry.jobId ? "Retrying..." : "Retry Job"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DLQPage() {
  const [retrying, setRetrying] = useState<string | null>(null);
  const [bulkRetrying, setBulkRetrying] = useState(false);
  const [selected, setSelected] = useState<DLQEntry | null>(null);

  const { data: entries, error } = useSWR<DLQEntry[]>("/api/jobs/dlq/list?limit=50", fetcher, { refreshInterval: 5000 });
  const loading = !entries && !error;

  async function retryJob(jobId: string) {
    setRetrying(jobId);
    try {
      const res = await apiFetch("/api/jobs/retry", {
        method: "POST",
        body: JSON.stringify({ jobId }),
      });
      if (res.ok) {
        mutate("/api/jobs/dlq/list?limit=50", (prev: DLQEntry[] = []) => prev.filter(e => e.jobId !== jobId), false);
        mutate("/api/jobs/dlq/list?limit=50");
      }
    } catch { /* handle error */ }
    finally { setRetrying(null); }
  }

  async function bulkRetry() {
    setBulkRetrying(true);
    try {
      const res = await apiFetch("/api/jobs/dlq/bulk-retry", { method: "POST", body: "{}" });
      if (res.ok) mutate("/api/jobs/dlq/list?limit=50");
    } catch { /* handle error */ }
    finally { setBulkRetrying(false); }
  }

  return (
    <div>
      {/* Detail Modal */}
      {selected && (
        <DetailModal
          entry={selected}
          onClose={() => setSelected(null)}
          onRetry={retryJob}
          retrying={retrying}
        />
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-100 tracking-tight">Dead Letter Queue</h2>
          <p className="text-sm text-gray-400 mt-1">
            Jobs that exhausted all retry attempts. Manually retry to requeue.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-sm font-semibold text-gray-400 bg-white/5 px-3 py-1.5 rounded-lg border border-white/10">
            {entries?.length || 0} entries
          </div>
          {entries && entries.length > 0 && (
            <button
              onClick={bulkRetry}
              disabled={bulkRetrying}
              className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-900/50 disabled:text-indigo-400 text-white text-sm font-medium rounded-lg px-4 py-1.5 shadow-lg shadow-indigo-600/20 transition-all border border-indigo-500/50"
            >
              {bulkRetrying ? "Retrying All..." : "Bulk Retry All"}
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => <div key={i} className="h-16 bg-white/5 rounded-lg animate-pulse" />)}
        </div>
      ) : !entries?.length ? (
        <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-12 text-center shadow-lg">
          <div className="text-5xl mb-4 opacity-50">✅</div>
          <p className="text-gray-400 font-medium">No dead letter entries. All jobs are healthy.</p>
        </div>
      ) : (
        <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 shadow-lg shadow-black/20 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.02] border-b border-white/10">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Job ID</th>
                <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Error</th>
                <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider w-24">Attempts</th>
                <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider w-36">Dead At</th>
                <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">
                  <span className="flex items-center gap-1.5">
                    <span>✨</span> AI Insight
                    <span className="text-[10px] text-indigo-400/60 font-normal normal-case">(click to expand)</span>
                  </span>
                </th>
                <th className="text-right px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider w-24">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {entries?.map(entry => (
                <tr key={entry.id} className="hover:bg-white/[0.04] transition-colors align-top">
                  <td className="px-4 py-3">
                    <button
                      onClick={() => setSelected(entry)}
                      className="group flex flex-col items-start gap-0.5"
                      title="Click to view full details"
                    >
                      <span className="font-mono text-xs font-semibold text-indigo-300 group-hover:text-indigo-200 transition-colors break-all text-left">
                        {entry.jobId}
                      </span>
                      <span className="text-[10px] text-gray-600 group-hover:text-indigo-400/60 transition-colors">
                        view details →
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3 text-red-400 text-xs font-medium">
                    {entry.lastError || "Unknown error"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-red-500/10 text-red-400 border border-red-500/20">
                      {entry.attempts} / 3
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-400 text-xs whitespace-nowrap">
                    {new Date(entry.deadAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    {entry.aiSummary ? (
                      <AIInsightCell summary={entry.aiSummary} />
                    ) : (
                      <span className="text-gray-500 text-xs italic">Analyzing...</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => retryJob(entry.jobId)}
                      disabled={retrying === entry.jobId}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300 disabled:opacity-50 disabled:cursor-not-allowed bg-indigo-500/10 hover:bg-indigo-500/20 px-3 py-1.5 rounded-lg transition-colors border border-indigo-500/20"
                    >
                      {retrying === entry.jobId ? (
                        <><span className="animate-spin text-lg leading-none">⟳</span> Retrying</>
                      ) : "Retry Job"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
