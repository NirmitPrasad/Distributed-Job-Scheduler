"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch, getWsUrl } from "@/lib/api";

const STATUS_COLORS: Record<string, string> = {
  QUEUED: "bg-amber-500/10 text-amber-400 border border-amber-500/20",
  SCHEDULED: "bg-blue-500/10 text-blue-400 border border-blue-500/20",
  CLAIMED: "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20",
  RUNNING: "bg-purple-500/10 text-purple-400 border border-purple-500/20",
  COMPLETED: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20",
  DEAD_LETTER: "bg-white/5 text-gray-300 border border-white/10",
  BLOCKED: "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20",
  FAILED: "bg-red-500/10 text-red-400 border border-red-500/20",
};

interface JobExecution {
  id: string;
  workerId: string;
  attempt: number;
  status: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  result?: any;
  error?: any;
}

interface JobLog {
  id: string;
  level: string;
  message: string;
  metadata: any;
  timestamp: string;
}

interface JobDetail {
  id: string;
  queueId: string;
  queueName: string;
  projectId: string;
  type: string;
  status: string;
  priority: number;
  payload: any;
  metadata: any;
  idempotencyKey: string | null;
  attempt: number;
  maxRetries: number;
  lastError: string | null;
  createdAt: string;
  scheduledAt: string | null;
  completedAt: string | null;
  executions: JobExecution[];
  logs: JobLog[];
}

export default function JobDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const wsRef = useRef<WebSocket | null>(null);

  const jobId = params.id as string;

  const fetchJob = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/jobs/${jobId}`);
      if (res.ok) {
        setJob(await res.json());
      }
    } catch {
      // not connected
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    fetchJob();

    try {
      const ws = new WebSocket(`${getWsUrl()}/ws`);
      wsRef.current = ws;
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (["JOB_UPDATED", "JOB_LOG"].includes(msg.type)) {
            // Only refetch if this job is updated
            if (msg.data?.id === jobId || msg.data?.jobId === jobId) {
              fetchJob();
            }
          }
        } catch { /* ignore */ }
      };
      return () => { ws.close(); };
    } catch { /* ws not available */ }

    // Fallback polling
    const interval = setInterval(fetchJob, 5000);
    return () => clearInterval(interval);
  }, [fetchJob, jobId]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-20 bg-white/5 rounded-xl animate-pulse" />
        <div className="h-64 bg-white/5 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!job) {
    return (
      <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-12 text-center shadow-lg">
        <div className="text-5xl mb-4 opacity-50">⚠️</div>
        <p className="text-gray-400 font-medium">Job not found.</p>
        <button onClick={() => router.push('/jobs')} className="mt-4 text-indigo-400 hover:text-indigo-300 text-sm font-semibold">
          &larr; Back to Jobs
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Header ────────────────────────────────────────────── */}
      <div className="flex items-center gap-4">
        <button onClick={() => router.push('/jobs')} className="p-2 bg-white/5 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white transition-colors">
          &larr;
        </button>
        <div>
          <h2 className="text-2xl font-bold text-gray-100 tracking-tight flex items-center gap-3">
            Job Details
            <span className={`px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${STATUS_COLORS[job.status] || "bg-white/5 text-gray-400"}`}>
              {job.status}
            </span>
          </h2>
          <p className="text-sm font-mono text-gray-400 mt-1">{job.id}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ── Left Column: Metadata & Payload ──────────────────── */}
        <div className="space-y-6 lg:col-span-1">
          <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-5 shadow-lg shadow-black/20">
            <h3 className="text-sm font-semibold text-gray-100 mb-4 border-b border-white/5 pb-2">Properties</h3>
            <div className="space-y-3">
              <MetadataRow label="Queue" value={job.queueName} />
              <MetadataRow label="Type" value={job.type} />
              <MetadataRow label="Attempts" value={`${job.attempt} / ${job.maxRetries}`} />
              <MetadataRow label="Priority" value={job.priority.toString()} />
              <MetadataRow label="Created" value={new Date(job.createdAt).toLocaleString()} />
              {job.completedAt && (
                <MetadataRow label="Completed" value={new Date(job.completedAt).toLocaleString()} />
              )}
            </div>
          </div>

          <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 shadow-lg shadow-black/20 overflow-hidden flex flex-col h-[400px]">
            <h3 className="text-sm font-semibold text-gray-100 p-4 border-b border-white/5 bg-white/[0.02]">Payload Data</h3>
            <div className="p-4 overflow-auto flex-1 bg-black/40">
              <pre className="text-xs text-emerald-400 font-mono">
                {JSON.stringify(job.payload, null, 2) || "{}"}
              </pre>
            </div>
          </div>
        </div>

        {/* ── Right Column: Timeline & Logs ────────────────────── */}
        <div className="space-y-6 lg:col-span-2">
          {job.lastError && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 shadow-lg shadow-black/20">
              <h3 className="text-sm font-bold text-red-400 mb-1">Latest Error</h3>
              <p className="text-xs text-red-300/80 font-mono whitespace-pre-wrap">{job.lastError}</p>
            </div>
          )}

          <div className="bg-[#0D1117] rounded-xl border border-white/10 shadow-lg shadow-black/20 overflow-hidden flex flex-col h-[600px]">
            <div className="px-5 py-3 border-b border-white/5 bg-white/[0.02] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
                <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              </div>
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Execution Logs</h3>
            </div>
            
            <div className="flex-1 overflow-auto p-4 font-mono text-xs space-y-2">
              {job.logs.length === 0 ? (
                <div className="text-gray-500 italic">No logs emitted for this job.</div>
              ) : (
                job.logs.map((log) => (
                  <div key={log.id} className="flex items-start gap-4 hover:bg-white/[0.02] py-1 px-2 rounded transition-colors group">
                    <span className="text-gray-600 whitespace-nowrap select-none">
                      {new Date(log.timestamp).toISOString().split('T')[1].replace('Z', '')}
                    </span>
                    <span className={`w-12 text-center uppercase font-bold select-none ${
                      log.level === 'error' ? 'text-red-400' :
                      log.level === 'warn' ? 'text-amber-400' : 'text-blue-400'
                    }`}>
                      {log.level}
                    </span>
                    <div className="flex-1">
                      <span className="text-gray-300">{log.message}</span>
                      {log.metadata && Object.keys(log.metadata).length > 0 && (
                        <div className="mt-1 text-gray-500 group-hover:text-gray-400 transition-colors">
                          {JSON.stringify(log.metadata)}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
          
          {job.executions.length > 0 && (
            <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 shadow-lg shadow-black/20 overflow-hidden">
              <h3 className="text-sm font-semibold text-gray-100 p-4 border-b border-white/5 bg-white/[0.02]">Execution History</h3>
              <div className="divide-y divide-white/5">
                {job.executions.map(exec => (
                  <div key={exec.id} className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                          exec.status === 'completed' ? 'bg-emerald-500/10 text-emerald-400' :
                          exec.status === 'failed' ? 'bg-red-500/10 text-red-400' : 'bg-blue-500/10 text-blue-400'
                        }`}>
                          {exec.status}
                        </span>
                        <span className="text-xs text-gray-400 font-mono">Attempt {exec.attempt}</span>
                      </div>
                      <span className="text-xs text-gray-500">{exec.durationMs ? `${exec.durationMs}ms` : 'Running...'}</span>
                    </div>
                    {exec.error && (
                      <div className="mt-2 text-xs text-red-400 font-mono bg-red-500/5 p-2 rounded border border-red-500/10">
                        {exec.error.message || JSON.stringify(exec.error)}
                      </div>
                    )}
                    {exec.result && (
                      <div className="mt-2 text-xs text-emerald-400 font-mono bg-emerald-500/5 p-2 rounded border border-emerald-500/10">
                        Result: {JSON.stringify(exec.result)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetadataRow({ label, value }: { label: string, value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-gray-500 uppercase font-semibold tracking-wider">{label}</span>
      <span className="text-sm font-medium text-gray-200">{value}</span>
    </div>
  );
}
