"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, getWsUrl } from "@/lib/api";

interface Job {
  id: string;
  status: string;
  type: string;
  queueName: string;
  queueId?: string;
  priority: number;
  attempt: number;
  lastError: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface QueueOption {
  id: string;
  name: string;
  isPaused: boolean;
}

const STATUS_COLORS: Record<string, string> = {
  QUEUED: "bg-amber-500/10 text-amber-400 border border-amber-500/20",
  SCHEDULED: "bg-blue-500/10 text-blue-400 border border-blue-500/20",
  CLAIMED: "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20",
  RUNNING: "bg-purple-500/10 text-purple-400 border border-purple-500/20",
  COMPLETED: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20",
  DEAD_LETTER: "bg-white/5 text-gray-300 border border-white/10",
  BLOCKED: "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20",
};

export default function JobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [queues, setQueues] = useState<QueueOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [triggerMsg, setTriggerMsg] = useState("");
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const router = useRouter();

  const fetchJobs = useCallback(async (reset = false) => {
    try {
      const params = new URLSearchParams();
      if (filter) params.set("status", filter);
      params.set("limit", "30");
      if (!reset && cursor) params.set("cursor", cursor);

      const res = await apiFetch(`/api/jobs?${params}`);
      if (res.ok) {
        const data = await res.json();
        if (reset) {
          setJobs(data.data || []);
        } else {
          setJobs(prev => [...prev, ...(data.data || [])]);
        }
        setHasMore(data.hasMore);
        if (data.data?.length) setCursor(data.data[data.data.length - 1].id);
      }
    } catch { /* not connected */ }
    finally { setLoading(false); }
  }, [filter, cursor]);

  const fetchQueues = useCallback(async () => {
    try {
      const res = await apiFetch("/api/queues");
      if (res.ok) setQueues(await res.json());
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    setLoading(true);
    setCursor(null);
    setJobs([]);
    fetchJobs(true);
    fetchQueues();

    try {
      const ws = new WebSocket(`${getWsUrl()}/ws`);
      wsRef.current = ws;
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (["JOB_CREATED", "JOB_UPDATED"].includes(msg.type)) {
            fetchJobs(true);
          }
        } catch { /* ignore */ }
      };
      return () => { ws.close(); };
    } catch { /* ws not available */ }

    const interval = setInterval(() => fetchJobs(true), 5000);
    return () => clearInterval(interval);
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleTrigger() {
    if (!queues.length) return;
    setTriggering(true);
    setTriggerMsg("");
    try {
      const targetQueue = queues.find(q => !q.isPaused) || queues[0];
      const res = await apiFetch("/api/jobs/trigger", {
        method: "POST",
        body: JSON.stringify({ queueId: targetQueue.id }),
      });
      if (res.ok) {
        setTriggerMsg(`Test job queued to ${targetQueue.name}`);
        fetchJobs(true);
      } else {
        setTriggerMsg("Failed to trigger");
      }
    } catch {
      setTriggerMsg("Could not reach API");
    } finally {
      setTriggering(false);
      setTimeout(() => setTriggerMsg(""), 3000);
    }
  }

  async function handleRetry(jobId: string) {
    setRetryingId(jobId);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/retry`, { method: "POST" });
      if (res.ok) {
        fetchJobs(true);
      }
    } catch { /* ignore */ }
    finally {
      setRetryingId(null);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-100 tracking-tight">Jobs</h2>
          <p className="text-sm text-gray-400 mt-1">Browse and filter all jobs across queues</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleTrigger}
            disabled={triggering || !queues.length}
            className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-900/50 disabled:text-indigo-400 text-white text-sm font-medium rounded-lg px-4 py-2 shadow-lg shadow-indigo-600/20 transition-all border border-indigo-500/50"
          >
            {triggering ? "Queuing..." : "Trigger Test Job"}
          </button>
          {triggerMsg && (
            <span className="text-xs text-emerald-400 font-medium">{triggerMsg}</span>
          )}
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="bg-black/20 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:ring-2 focus:ring-indigo-500/50 outline-none appearance-none cursor-pointer"
          >
            <option value="" className="bg-gray-900">All statuses</option>
            <option value="QUEUED" className="bg-gray-900">Queued</option>
            <option value="SCHEDULED" className="bg-gray-900">Scheduled</option>
            <option value="RUNNING" className="bg-gray-900">Running</option>
            <option value="COMPLETED" className="bg-gray-900">Completed</option>
            <option value="FAILED" className="bg-gray-900">Failed</option>
            <option value="DEAD_LETTER" className="bg-gray-900">Dead Letter</option>
            <option value="BLOCKED" className="bg-gray-900">Blocked</option>
          </select>
        </div>
      </div>

      {loading && jobs.length === 0 ? (
        <div className="space-y-2">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="h-12 bg-white/5 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-12 text-center shadow-lg">
          <div className="text-5xl mb-4 opacity-50">📭</div>
          <p className="text-gray-400 font-medium">No jobs found with the current filter.</p>
        </div>
      ) : (
        <>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 shadow-lg shadow-black/20 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-white/[0.02] border-b border-white/10">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Status</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Type</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Queue</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Priority</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Attempts</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Error</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider w-20">Actions</th>
                  <th className="text-right px-4 py-2.5 font-medium text-gray-400 text-xs uppercase tracking-wider">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-white/[0.04] transition-colors">
                    <td className="px-4 py-2.5">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${STATUS_COLORS[job.status] || "bg-white/5 text-gray-400 border border-white/10"}`}>
                        {job.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs">{job.type}</td>
                    <td className="px-4 py-2.5 font-semibold text-gray-200 text-xs">{job.queueName}</td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs">{job.priority}</td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs">
                      {job.attempt > 0 ? (
                        <span className="text-amber-400 font-semibold bg-amber-500/10 px-1.5 py-0.5 rounded">{job.attempt}</span>
                      ) : (
                        <span>0</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-red-400 max-w-[220px] truncate text-xs font-medium" title={job.lastError || ""}>
                      {job.lastError || <span className="text-gray-600">-</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => router.push(`/jobs/${job.id}`)}
                          className="text-xs font-semibold text-gray-400 hover:text-white transition-colors bg-white/5 hover:bg-white/10 px-2 py-1 rounded"
                        >
                          View Logs
                        </button>
                        {(job.status === "FAILED" || job.status === "DEAD_LETTER") && (
                          <button
                            onClick={() => handleRetry(job.id)}
                            disabled={retryingId === job.id}
                            className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 disabled:text-gray-600 transition-colors bg-indigo-500/10 hover:bg-indigo-500/20 px-2 py-1 rounded"
                          >
                            {retryingId === job.id ? "Retrying..." : "Retry"}
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right text-gray-400 text-xs whitespace-nowrap">
                      {formatRelativeTime(job.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasMore && (
            <div className="text-center mt-6">
              <button
                onClick={() => fetchJobs(false)}
                className="text-sm text-indigo-400 hover:text-indigo-300 font-semibold bg-white/5 hover:bg-white/10 px-4 py-2 rounded-lg transition-colors border border-white/5"
              >
                Load more
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function formatRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
