"use client";

import { useState } from "react";
import useSWR, { mutate } from "swr";
import { apiFetch } from "@/lib/api";

const fetcher = (url: string) => apiFetch(url).then(res => res.json());

interface Queue {
  id: string;
  name: string;
  concurrencyLimit: number;
  isPaused: boolean;
  priority: number;
  retryStrategy: string;
  maxRetries: number;
  retryBaseDelayMs: number;
  retryMaxDelayMs: number;
  description: string | null;
  project: { id: string; name: string; slug: string };
  stats: { queued: number; running: number; completed: number; failed: number; total: number };
}

export default function QueuesPage() {
  const [editingQueue, setEditingQueue] = useState<Queue | null>(null);
  const [editForm, setEditForm] = useState({
    retryStrategy: "EXPONENTIAL_BACKOFF",
    maxRetries: 3,
    retryBaseDelayMs: 1000,
    retryMaxDelayMs: 60000,
  });

  const { data: queues, error } = useSWR<Queue[]>("/api/stats/queues", fetcher, { refreshInterval: 5000 });
  const loading = !queues && !error;

  const handleTogglePause = async (queue: Queue) => {
    try {
      const action = queue.isPaused ? "resume" : "pause";
      await apiFetch(`/api/queues/${queue.id}/${action}`, { method: "POST" });
      mutate("/api/stats/queues");
    } catch { /* error */ }
  };

  const handleConcurrencyChange = async (queue: Queue, newLimit: number) => {
    try {
      mutate("/api/stats/queues", (prev: Queue[] = []) => 
        prev.map(q => q.id === queue.id ? { ...q, concurrencyLimit: newLimit } : q), 
        false
      );
      
      await apiFetch(`/api/queues/${queue.id}`, { 
        method: "PATCH", 
        body: JSON.stringify({ concurrencyLimit: newLimit }) 
      });
      mutate("/api/stats/queues");
    } catch { 
      mutate("/api/stats/queues");
    }
  };

  const handleSaveBackoff = async () => {
    if (!editingQueue) return;
    try {
      mutate("/api/stats/queues", (prev: Queue[] = []) => 
        prev.map(q => q.id === editingQueue.id ? { ...q, ...editForm } : q), 
        false
      );
      await apiFetch(`/api/queues/${editingQueue.id}`, {
        method: "PATCH",
        body: JSON.stringify(editForm),
      });
      mutate("/api/stats/queues");
      setEditingQueue(null);
    } catch {
      mutate("/api/stats/queues");
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-100 tracking-tight">Queues</h2>
          <p className="text-sm text-gray-400 mt-1">{queues?.length || 0} queues across all projects</p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map(i => <div key={i} className="h-24 bg-white/5 rounded-xl animate-pulse" />)}
        </div>
      ) : !queues?.length ? (
        <EmptyState />
      ) : (
        <div className="grid gap-4">
          {queues.map(q => (
            <div key={q.id} className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-5 hover:bg-white/[0.07] hover:border-white/20 transition-all shadow-lg shadow-black/20 group">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <div className={`w-2 h-2 rounded-full shadow-[0_0_8px_currentColor] ${q.isPaused ? "text-amber-400 bg-amber-400" : "text-emerald-400 bg-emerald-400"}`} />
                    <h3 className="text-lg font-semibold text-gray-100 group-hover:text-indigo-300 transition-colors">{q.name}</h3>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase tracking-wide border ${
                      q.isPaused ? "bg-amber-500/10 text-amber-400 border-amber-500/20" : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                    }`}>
                      {q.isPaused ? "Paused" : "Active"}
                    </span>
                  </div>
                  <p className="text-xs text-gray-400 mt-1.5 font-medium">{q.project.name} <span className="text-gray-600 mx-1">&middot;</span> {q.description || "No description"}</p>
                </div>
                <div className="flex items-center gap-3 bg-black/20 rounded-lg p-1 border border-white/5">
                  <button 
                    onClick={() => {
                      setEditForm({
                        retryStrategy: q.retryStrategy,
                        maxRetries: q.maxRetries,
                        retryBaseDelayMs: q.retryBaseDelayMs || 1000,
                        retryMaxDelayMs: q.retryMaxDelayMs || 60000,
                      });
                      setEditingQueue(q);
                    }}
                    className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-md transition-all bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500/30"
                  >
                    Edit
                  </button>
                  <button 
                    onClick={() => handleTogglePause(q)}
                    className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-md transition-all ${q.isPaused ? "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30" : "bg-amber-500/20 text-amber-400 hover:bg-amber-500/30"}`}
                  >
                    {q.isPaused ? "Resume" : "Pause"}
                  </button>
                  <div className="text-right px-3 py-1.5 border-l border-white/10">
                    <span className="text-[10px] text-gray-500 uppercase font-semibold tracking-wider block">Priority</span>
                    <div className="text-sm font-bold text-gray-200">{q.priority}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-3 mb-4 bg-black/20 rounded-xl p-3 border border-white/5">
                <MiniStat label="Queued" value={q.stats.queued} color="text-amber-400" />
                <MiniStat label="Running" value={q.stats.running} color="text-indigo-400" />
                <MiniStat label="Completed" value={q.stats.completed} color="text-emerald-400" />
                <MiniStat label="Failed" value={q.stats.failed} color="text-red-400" />
                <MiniStat label="Total" value={q.stats.total} color="text-gray-300" />
              </div>

              <div className="flex items-center justify-between gap-5 text-xs text-gray-400 font-medium">
                <div className="flex items-center gap-3 flex-1 max-w-xs">
                  <span className="text-gray-500">Concurrency: <span className="text-gray-200 w-6 inline-block">{q.concurrencyLimit}</span></span>
                  <input 
                    type="range" 
                    min="1" 
                    max="50" 
                    value={q.concurrencyLimit}
                    onChange={(e) => handleConcurrencyChange(q, parseInt(e.target.value, 10))}
                    className="flex-1 accent-indigo-500 cursor-pointer h-1.5 bg-gray-700 rounded-lg appearance-none"
                  />
                </div>
                <div className="flex items-center gap-5">
                  <span className="flex items-center gap-1.5"><span className="text-gray-500">Retry:</span> <span className="text-gray-200">{q.retryStrategy}</span></span>
                  <span className="flex items-center gap-1.5"><span className="text-gray-500">Max retries:</span> <span className="text-gray-200">{q.maxRetries}</span></span>
                </div>
              </div>

              {q.stats.total > 0 && (
                <div className="mt-4 h-1.5 bg-black/40 rounded-full overflow-hidden flex shadow-inner">
                  <div className="bg-gradient-to-r from-emerald-600 to-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.5)]" style={{ width: `${(q.stats.completed / q.stats.total) * 100}%` }} />
                  <div className="bg-gradient-to-r from-red-600 to-red-400 shadow-[0_0_10px_rgba(239,68,68,0.5)]" style={{ width: `${(q.stats.failed / q.stats.total) * 100}%` }} />
                  <div className="bg-gradient-to-r from-amber-600 to-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.5)]" style={{ width: `${((q.stats.queued + q.stats.running) / q.stats.total) * 100}%` }} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {editingQueue && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-[#1a1b1e] border border-white/10 rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-white/5 bg-white/[0.02] flex justify-between items-center">
              <h3 className="text-lg font-semibold text-gray-100">Edit Backoff Settings</h3>
              <button onClick={() => setEditingQueue(null)} className="text-gray-400 hover:text-white transition-colors">✕</button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">Retry Strategy</label>
                <select
                  value={editForm.retryStrategy}
                  onChange={e => setEditForm(prev => ({ ...prev, retryStrategy: e.target.value }))}
                  className="w-full bg-[#141517] border border-white/10 rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="FIXED_DELAY">Fixed Delay</option>
                  <option value="LINEAR_BACKOFF">Linear Backoff</option>
                  <option value="EXPONENTIAL_BACKOFF">Exponential Backoff</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">Max Retries</label>
                <input
                  type="number"
                  min="0"
                  value={editForm.maxRetries}
                  onChange={e => setEditForm(prev => ({ ...prev, maxRetries: parseInt(e.target.value) || 0 }))}
                  className="w-full bg-[#141517] border border-white/10 rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">Base Delay (ms)</label>
                <input
                  type="number"
                  min="100"
                  value={editForm.retryBaseDelayMs}
                  onChange={e => setEditForm(prev => ({ ...prev, retryBaseDelayMs: parseInt(e.target.value) || 1000 }))}
                  className="w-full bg-[#141517] border border-white/10 rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">Max Delay (ms)</label>
                <input
                  type="number"
                  min="1000"
                  value={editForm.retryMaxDelayMs}
                  onChange={e => setEditForm(prev => ({ ...prev, retryMaxDelayMs: parseInt(e.target.value) || 60000 }))}
                  className="w-full bg-[#141517] border border-white/10 rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div className="px-5 py-4 border-t border-white/5 bg-white/[0.01] flex justify-end gap-3">
              <button onClick={() => setEditingQueue(null)} className="px-4 py-2 text-sm font-medium text-gray-300 hover:text-white transition-colors">
                Cancel
              </button>
              <button onClick={handleSaveBackoff} className="bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg px-4 py-2 shadow-lg transition-all">
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="text-center">
      <div className={`text-xl font-bold ${color}`}>{value}</div>
      <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mt-0.5">{label}</div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-12 text-center shadow-lg">
      <div className="text-5xl mb-4 opacity-50">📭</div>
      <p className="text-gray-400 font-medium">No queues found. Create a project and queue to get started.</p>
    </div>
  );
}
