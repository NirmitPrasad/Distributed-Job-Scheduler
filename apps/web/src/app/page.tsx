"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { apiFetch, getWsUrl, isAdmin } from "@/lib/api";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";

interface GlobalStats {
  queued: number;
  running: number;
  completed: number;
  failed: number;
  deadLetter: number;
  workers: number;
}

interface ThroughputPoint {
  hour: string;
  completed: number;
  failed: number;
}

interface QueueOverview {
  id: string;
  name: string;
  isPaused: boolean;
  concurrencyLimit: number;
  project: { name: string };
  stats: { queued: number; running: number; completed: number; failed: number; total: number };
}

interface WorkerOverview {
  id: string;
  hostname: string | null;
  pid: number | null;
  isAlive: boolean;
  lastHeartbeat: string;
  activeJobs: number;
  completedJobs: number;
}

export default function DashboardPage() {
  const [stats, setStats] = useState<GlobalStats | null>(null);
  const [throughput, setThroughput] = useState<ThroughputPoint[]>([]);
  const [queues, setQueues] = useState<QueueOverview[]>([]);
  const [workers, setWorkers] = useState<WorkerOverview[]>([]);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [showTriggerModal, setShowTriggerModal] = useState(false);
  const [dependencyId, setDependencyId] = useState("");
  const [triggerQueueId, setTriggerQueueId] = useState("");
  const [shardingEnabled, setShardingEnabled] = useState(false);
  const [triggerMsg, setTriggerMsg] = useState("");
  const [confirmModal, setConfirmModal] = useState<{ title: string; message: string; icon: string; accent: string; onConfirm: () => void } | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const admin = isAdmin();

  const fetchData = useCallback(async () => {
    try {
      const [statsRes, tpRes, qRes] = await Promise.all([
        apiFetch("/api/stats"),
        apiFetch("/api/stats/throughput"),
        apiFetch("/api/stats/queues"),
      ]);
      if (statsRes.ok) setStats(await statsRes.json());
      if (tpRes.ok) setThroughput(await tpRes.json());
      if (qRes.ok) setQueues(await qRes.json());

      if (admin) {
        const [wRes, sRes] = await Promise.all([
          apiFetch("/api/stats/workers"),
          apiFetch("/api/stats/sharding"),
        ]);
        if (wRes.ok) setWorkers(await wRes.json());
        if (sRes.ok) {
          const sData = await sRes.json();
          setShardingEnabled(sData.shardingEnabled);
        }
      }
    } catch {
      // API not available
    } finally {
      setLoading(false);
    }
  }, [admin]);

  useEffect(() => {
    fetchData();
    try {
      const ws = new WebSocket(`${getWsUrl()}/ws`);
      wsRef.current = ws;
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (["JOB_CREATED", "JOB_UPDATED", "WORKER_HEARTBEAT"].includes(msg.type)) {
            fetchData();
          }
        } catch { /* ignore parse errors */ }
      };
      ws.onerror = () => { /* fallback to polling */ };
      return () => { ws.close(); };
    } catch {
      // WebSocket not available
    }
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [fetchData]);

  async function handleTriggerTestJob() {
    if (!queues.length) return;
    setTriggering(true);
    setTriggerMsg("");
    try {
      const targetQueue = queues.find(q => !q.isPaused) || queues[0];
      const res = await apiFetch("/api/jobs/trigger", {
        method: "POST",
        body: JSON.stringify({ queueId: triggerQueueId || targetQueue.id, dependencyId: dependencyId || undefined }),
      });
      if (res.ok) {
        setTriggerMsg(`Job queued to ${targetQueue.name}${dependencyId ? ' (Blocked by parent)' : ''}`);
        fetchData();
      } else {
        const data = await res.json().catch(() => ({}));
        setTriggerMsg(data?.error?.message || "Failed to trigger job");
      }
    } catch {
      setTriggerMsg("Could not reach API");
    } finally {
      setTriggering(false);
      setShowTriggerModal(false);
      setDependencyId("");
      setTimeout(() => setTriggerMsg(""), 3000);
    }
  }

  function handleToggleSharding() {
    setConfirmModal({
      title: "Toggle Queue Sharding",
      message: `Queue sharding is currently ${shardingEnabled ? "ON" : "OFF"}. Are you sure you want to ${shardingEnabled ? "disable" : "enable"} global queue sharding? This affects how tasks are distributed across database partitions.`,
      icon: "⚡",
      accent: "indigo",
      onConfirm: async () => {
        try {
          const newVal = !shardingEnabled;
          const res = await apiFetch("/api/stats/sharding", {
            method: "POST",
            body: JSON.stringify({ enabled: newVal }),
          });
          if (res.ok) setShardingEnabled(newVal);
        } catch {}
      },
    });
  }

  function handleEvictWorker(id: string) {
    setConfirmModal({
      title: "Deregister Worker",
      message: "Are you sure you want to deregister this worker? All active jobs claimed by this worker will be pushed back to QUEUED status so healthy nodes can pick them up.",
      icon: "🔌",
      accent: "red",
      onConfirm: async () => {
        try {
          const res = await apiFetch(`/api/workers/${id}/evict`, { method: "POST" });
          if (res.ok) fetchData();
        } catch {}
      },
    });
  }

  async function handleExportTelemetry() {
    try {
      const res = await apiFetch("/api/stats/export");
      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "telemetry-export.json";
        a.click();
        window.URL.revokeObjectURL(url);
      }
    } catch {}
  }

  const totalJobs = stats ? stats.queued + stats.running + stats.completed + stats.failed + stats.deadLetter : 0;
  const successRate = totalJobs > 0 ? ((stats!.completed / totalJobs) * 100).toFixed(1) : "0";

  const formattedThroughput = throughput.map(p => ({
    ...p,
    formattedHour: `${new Date(p.hour).getHours()}:00`,
    completedPerSec: Number((p.completed / 3600).toFixed(4)),
    failedPerSec: Number((p.failed / 3600).toFixed(4))
  }));

  return (
    <div className="space-y-8">
      {confirmModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          onClick={e => { if (e.target === e.currentTarget) setConfirmModal(null); }}
        >
          <div className="absolute inset-0 bg-black/70 backdrop-blur-md" onClick={() => setConfirmModal(null)} />
          <div
            className="relative z-10 w-full max-w-sm bg-[#0d1117] border border-white/10 rounded-2xl shadow-2xl shadow-black/70 overflow-hidden"
            style={{ animation: "slideUp 0.2s cubic-bezier(0.34,1.56,0.64,1)" }}
          >
            <div className={`h-0.5 w-full ${confirmModal.accent === "red" ? "bg-gradient-to-r from-red-600 via-red-400 to-red-600" : "bg-gradient-to-r from-indigo-600 via-purple-400 to-indigo-600"}`} />
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0 ${confirmModal.accent === "red" ? "bg-red-500/15 border border-red-500/30" : "bg-indigo-500/15 border border-indigo-500/30"}`}>
                  {confirmModal.icon}
                </div>
                <h3 className="text-base font-bold text-gray-100">{confirmModal.title}</h3>
              </div>
              <p className="text-sm text-gray-400 leading-relaxed mb-6">{confirmModal.message}</p>
              <div className="flex gap-3">
                <button
                  onClick={() => setConfirmModal(null)}
                  className="flex-1 py-2 text-sm font-semibold text-gray-400 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-all"
                >
                  Cancel
                </button>
                <button
                  onClick={() => { confirmModal.onConfirm(); setConfirmModal(null); }}
                  className={`flex-1 py-2 text-sm font-semibold text-white rounded-xl transition-all shadow-lg ${
                    confirmModal.accent === "red"
                      ? "bg-red-600 hover:bg-red-500 shadow-red-600/30 border border-red-500/50"
                      : "bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/30 border border-indigo-500/50"
                  }`}
                >
                  Confirm
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between">

        <div>
          <h2 className="text-2xl font-bold text-gray-100 tracking-tight">
            {admin ? "System Dashboard" : "Project Dashboard"}
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            {admin ? "Global overview of all queues, jobs, and workers" : "Overview of your projects and queues"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {admin && (
            <>
              <button
                onClick={handleExportTelemetry}
                className="bg-white/5 hover:bg-white/10 text-white text-sm font-medium rounded-lg px-4 py-2 transition-all border border-white/10"
              >
                Export Telemetry
              </button>
              <button
                onClick={handleToggleSharding}
                className={`${
                  shardingEnabled ? "bg-emerald-600 hover:bg-emerald-500 border-emerald-500/50" : "bg-gray-600 hover:bg-gray-500 border-gray-500/50"
                } text-white text-sm font-medium rounded-lg px-4 py-2 shadow-lg transition-all border`}
              >
                {shardingEnabled ? "Sharding: ON" : "Sharding: OFF"}
              </button>
            </>
          )}
          <button
            onClick={() => {
              setTriggerQueueId(queues[0]?.id || "");
              setShowTriggerModal(true);
            }}
            disabled={!queues.length}
            className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-900/50 disabled:text-indigo-400 text-white text-sm font-medium rounded-lg px-4 py-2 shadow-lg shadow-indigo-600/20 transition-all border border-indigo-500/50"
          >
            Trigger Test Job
          </button>
          {triggerMsg && (
            <span className="text-xs text-emerald-400 font-medium">{triggerMsg}</span>
          )}
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
            <span className="text-xs text-gray-500">Live</span>
          </div>
        </div>
      </div>

      {/* ── Stat Cards ───────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <StatCard label="Queued" value={stats?.queued} color="bg-amber-500/10 text-amber-400 border-amber-500/20 shadow-amber-500/5" icon="⏳" loading={loading} />
        <StatCard label="Running" value={stats?.running} color="bg-indigo-500/10 text-indigo-400 border-indigo-500/20 shadow-indigo-500/5" icon="▶" loading={loading} />
        <StatCard label="Completed" value={stats?.completed} color="bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-emerald-500/5" icon="✓" loading={loading} />
        <StatCard label="Failed" value={stats?.failed} color="bg-red-500/10 text-red-400 border-red-500/20 shadow-red-500/5" icon="✗" loading={loading} />
        <StatCard label="Dead Letter" value={stats?.deadLetter} color="bg-white/5 text-gray-300 border-white/10 shadow-black/20" icon="☠" loading={loading} />
        {admin && <StatCard label="Workers" value={stats?.workers} color="bg-purple-500/10 text-purple-400 border-purple-500/20 shadow-purple-500/5" icon="⚙" loading={loading} />}
      </div>

      {/* ── Success Rate + Total ─────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-5 shadow-lg shadow-black/20">
          <div className="text-sm text-gray-400 mb-1">Success Rate</div>
          <div className="text-3xl font-bold text-emerald-400">
            {loading ? <div className="h-8 w-20 bg-white/10 rounded animate-pulse" /> : `${successRate}%`}
          </div>
          <div className="mt-3 h-2 bg-black/40 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 rounded-full shadow-[0_0_10px_rgba(52,211,153,0.5)] transition-all duration-500" style={{ width: `${successRate}%` }} />
          </div>
        </div>
        <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-5 shadow-lg shadow-black/20">
          <div className="text-sm text-gray-400 mb-1">Total Jobs (24h)</div>
          <div className="text-3xl font-bold text-gray-100">
            {loading ? <div className="h-8 w-20 bg-white/10 rounded animate-pulse" /> : totalJobs.toLocaleString()}
          </div>
          <div className="text-xs text-gray-500 mt-2">
            Across {queues.length} queues
          </div>
        </div>
      </div>

      {/* ── Throughput Chart ──────────────────────────────────── */}
      <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-5 shadow-lg shadow-black/20">
        <h3 className="text-sm font-semibold text-gray-100 mb-4">Throughput (jobs/sec)</h3>
        {loading ? (
          <div className="h-40 bg-white/5 rounded animate-pulse" />
        ) : throughput.length === 0 ? (
          <div className="h-40 flex items-center justify-center text-gray-500 text-sm">No throughput data yet</div>
        ) : (
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={formattedThroughput} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorCompleted" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.8}/>
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorFailed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.8}/>
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <XAxis dataKey="formattedHour" stroke="#6b7280" fontSize={10} tickLine={false} axisLine={false} minTickGap={30} />
                <YAxis stroke="#6b7280" fontSize={10} tickLine={false} axisLine={false} width={40} />
                <Tooltip 
                  contentStyle={{ backgroundColor: "#1f2937", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "8px", color: "#f3f4f6", fontSize: "12px" }}
                  itemStyle={{ fontSize: "12px" }}
                />
                <Area type="monotone" dataKey="completedPerSec" name="Completed (jobs/s)" stroke="#10b981" fillOpacity={1} fill="url(#colorCompleted)" stackId="1" />
                <Area type="monotone" dataKey="failedPerSec" name="Failed (jobs/s)" stroke="#ef4444" fillOpacity={1} fill="url(#colorFailed)" stackId="1" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* ── Admin: Worker Overview ────────────────────────────── */}
      {admin && workers.length > 0 && (
        <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 shadow-lg shadow-black/20 overflow-hidden">
          <div className="px-5 py-4 border-b border-white/5 bg-white/[0.02]">
            <h3 className="text-sm font-semibold text-gray-100">Workers</h3>
          </div>
          <div className="divide-y divide-white/5">
            {workers.map(w => (
              <div key={w.id} className="px-5 py-3.5 flex items-center justify-between hover:bg-white/[0.04] transition-colors">
                <div className="flex items-center gap-3">
                  <div className={`w-2.5 h-2.5 rounded-full ${w.isAlive ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]" : "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)]"}`} />
                  <div>
                    <div className="text-sm font-medium text-gray-200">{w.hostname || w.id.slice(0, 8)}</div>
                    <div className="text-xs text-gray-500">PID {w.pid || "unknown"}</div>
                  </div>
                </div>
                <div className="flex items-center gap-5 text-xs text-gray-400 font-medium">
                  <span className="flex items-center gap-1.5"><span className="text-gray-500">Active</span> <span className="text-gray-300">{w.activeJobs}</span></span>
                  <span className="flex items-center gap-1.5"><span className="text-gray-500">Done</span> <span className="text-emerald-400">{w.completedJobs}</span></span>
                  <span className="text-gray-500 bg-white/5 px-2 py-0.5 rounded-md">{formatRelativeTime(w.lastHeartbeat)}</span>
                  {w.isAlive && (
                    <button
                      onClick={() => handleEvictWorker(w.id)}
                      className="ml-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 px-2 py-1 rounded border border-red-500/20 transition-colors"
                    >
                      Evict
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Queue Breakdown ──────────────────────────────────── */}
      <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 shadow-lg shadow-black/20 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/5 bg-white/[0.02]">
          <h3 className="text-sm font-semibold text-gray-100">Queue Breakdown</h3>
        </div>
        {loading ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3].map(i => <div key={i} className="h-10 bg-white/5 rounded animate-pulse" />)}
          </div>
        ) : (
          <div className="divide-y divide-white/5">
            {queues.map(q => {
              const total = q.stats.total || 1;
              const completedPct = (q.stats.completed / total) * 100;
              const failedPct = (q.stats.failed / total) * 100;
              return (
                <div key={q.id} className="px-5 py-4 hover:bg-white/[0.04] transition-colors">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-2 h-2 rounded-full shadow-[0_0_8px_currentColor] ${q.isPaused ? "text-amber-400 bg-amber-400" : "text-emerald-400 bg-emerald-400"}`} />
                      <span className="text-sm font-semibold text-gray-200">{q.name}</span>
                      <span className="text-xs text-gray-500 border border-white/10 rounded px-1.5 py-0.5">/ {q.project.name}</span>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-medium">
                      <span className="text-amber-400" title="Queued">{q.stats.queued} queued</span>
                      <span className="text-indigo-400" title="Running">{q.stats.running} running</span>
                      <span className="text-emerald-400" title="Completed">{q.stats.completed} done</span>
                      <span className="text-red-500" title="Failed">{q.stats.failed} failed</span>
                      <span className="text-gray-500 bg-white/5 px-2 py-0.5 rounded-md">cap: {q.concurrencyLimit}</span>
                    </div>
                  </div>
                  <div className="h-1.5 bg-black/40 rounded-full overflow-hidden flex">
                    <div className="bg-gradient-to-r from-emerald-600 to-emerald-400 transition-all duration-500" style={{ width: `${completedPct}%` }} />
                    <div className="bg-gradient-to-r from-red-600 to-red-400 transition-all duration-500" style={{ width: `${failedPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showTriggerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-[#1a1b1e] border border-white/10 rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-white/5 bg-white/[0.02] flex justify-between items-center">
              <h3 className="text-lg font-semibold text-gray-100">Trigger Test Job</h3>
              <button onClick={() => setShowTriggerModal(false)} className="text-gray-400 hover:text-white transition-colors">
                ✕
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">Select Queue</label>
                <select
                  value={triggerQueueId}
                  onChange={e => setTriggerQueueId(e.target.value)}
                  className="w-full bg-[#141517] border border-white/10 rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-indigo-500"
                >
                  {queues.filter(q => !q.isPaused).map(q => (
                    <option key={q.id} value={q.id}>{q.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">
                  Dependency Job ID (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 123e4567-e89b-12d3-a456-426614174000"
                  value={dependencyId}
                  onChange={e => setDependencyId(e.target.value)}
                  className="w-full bg-[#141517] border border-white/10 rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-indigo-500 placeholder-gray-600"
                />
                <p className="text-xs text-gray-500 mt-1">If provided, this new job will remain BLOCKED until the dependency job completes.</p>
              </div>
            </div>
            <div className="px-5 py-4 border-t border-white/5 bg-white/[0.01] flex justify-end gap-3">
              <button
                onClick={() => setShowTriggerModal(false)}
                className="px-4 py-2 text-sm font-medium text-gray-300 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleTriggerTestJob}
                disabled={triggering}
                className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg px-4 py-2 shadow-lg transition-all"
              >
                {triggering ? "Queuing..." : "Trigger"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, color, icon, loading }: {
  label: string;
  value: number | undefined;
  color: string;
  icon: string;
  loading: boolean;
}) {
  return (
    <div className={`${color} rounded-xl p-4 border backdrop-blur-sm shadow-lg`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider opacity-90">{label}</span>
        <span className="text-sm opacity-70">{icon}</span>
      </div>
      <div className="text-3xl font-bold mt-3">
        {loading ? (
          <div className="h-9 w-16 bg-white/10 rounded animate-pulse" />
        ) : (
          (value ?? 0).toLocaleString()
        )}
      </div>
    </div>
  );
}

function formatRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ago`;
}
