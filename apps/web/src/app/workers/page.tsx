"use client";

import { useEffect, useState, useCallback } from "react";
import { apiFetch } from "@/lib/api";

interface Worker {
  id: string;
  hostname: string | null;
  pid: number | null;
  isAlive: boolean;
  lastHeartbeat: string;
  startedAt: string;
  version: string | null;
  activeJobs: number;
  completedJobs: number;
  failedJobs: number;
  recentHeartbeats: Array<{ timestamp: string; activeJobs: number }>;
}

// ── Smooth bezier curve builder ──────────────────────────────────────
function buildSmoothPath(pts: [number, number][]): string {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const cpx = (x0 + x1) / 2;
    d += ` C${cpx},${y0} ${cpx},${y1} ${x1},${y1}`;
  }
  return d;
}

function HeartbeatGraph({
  heartbeats,
  isAlive,
  label,
}: {
  heartbeats: Array<{ timestamp: string; activeJobs: number }>;
  isAlive: boolean;
  label: string;
}) {
  const W = 800;
  const H = 80;
  const padX = 6;
  const padY = 8;

  const sorted = [...heartbeats].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  const times = sorted.map(h => new Date(h.timestamp).getTime());
  const jobs = sorted.map(h => h.activeJobs);
  const maxJobs = Math.max(...jobs, 1);
  const minTime = times[0] ?? Date.now() - 1800_000;
  const maxTime = times[times.length - 1] ?? Date.now();
  const timeRange = Math.max(maxTime - minTime, 1);

  const toXY = (i: number): [number, number] => {
    const x = padX + ((times[i] - minTime) / timeRange) * (W - padX * 2);
    const y = H - padY - (jobs[i] / maxJobs) * (H - padY * 2);
    return [x, y];
  };

  const pts = sorted.map((_, i) => toXY(i));
  const linePath = buildSmoothPath(pts);

  // Area path: drop down to baseline on both ends
  const areaPath = pts.length > 1
    ? `M${pts[0][0]},${H - padY} ${linePath.replace(/^M[^C]+/, "")} L${pts[pts.length - 1][0]},${H - padY} Z`
    : "";

  const gradId = `hbGrad-${label.replace(/\s+/g, "")}`;
  const glowId = `hbGlow-${label.replace(/\s+/g, "")}`;
  const lineColor = isAlive ? "#818cf8" : "#f87171";
  const glowColor = isAlive ? "#6366f1" : "#ef4444";
  const gradTop = isAlive ? "rgba(129,140,248,0.35)" : "rgba(248,113,113,0.35)";
  const gradBot = "rgba(0,0,0,0)";

  const startLabel = sorted.length > 0
    ? new Date(sorted[0].timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "--:--";
  const endLabel = sorted.length > 0
    ? new Date(sorted[sorted.length - 1].timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "--:--";
  const peakJobs = Math.max(...jobs, 0);

  return (
    <div className="rounded-xl overflow-hidden bg-[#080b12] border border-white/[0.06]">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        style={{ height: 90 }}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={gradTop} />
            <stop offset="100%" stopColor={gradBot} />
          </linearGradient>
          <filter id={glowId} x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Horizontal grid lines */}
        {[0.25, 0.5, 0.75].map(r => (
          <line
            key={r}
            x1={0} y1={H * r}
            x2={W} y2={H * r}
            stroke="rgba(255,255,255,0.04)"
            strokeWidth="1"
            strokeDasharray="4 6"
          />
        ))}

        {/* Area fill */}
        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

        {/* Main glow line (blurred duplicate) */}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={glowColor}
            strokeWidth="4"
            strokeOpacity="0.25"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Main line */}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={lineColor}
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Data dots — only render if reasonable count */}
        {sorted.length <= 60 && pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="2.5" fill={lineColor} opacity="0.85">
            <title>{new Date(sorted[i].timestamp).toLocaleTimeString()} — {sorted[i].activeJobs} active jobs</title>
          </circle>
        ))}

        {/* Flatline marker for dead workers with no activity */}
        {!isAlive && peakJobs === 0 && linePath === "" && (
          <line
            x1={padX} y1={H - padY}
            x2={W - padX} y2={H - padY}
            stroke="#f87171" strokeWidth="1" strokeDasharray="6 4" strokeOpacity="0.4"
          />
        )}
      </svg>

      {/* Bottom legend */}
      <div className="flex items-center justify-between px-3 py-1.5 border-t border-white/[0.04] bg-white/[0.015]">
        <span className="text-[10px] text-gray-600 tabular-nums">{startLabel}</span>
        <div className="flex items-center gap-3">
          <span className="text-[10px] text-gray-500">
            peak <span className="text-gray-300 font-semibold">{peakJobs}</span> active
          </span>
          <span className="text-[10px] text-gray-500">
            <span className="text-gray-300 font-semibold">{sorted.length}</span> pings
          </span>
          {!isAlive && (
            <span className="text-[10px] font-semibold text-red-400 uppercase tracking-widest">offline</span>
          )}
        </div>
        <span className="text-[10px] text-gray-600 tabular-nums">{endLabel}</span>
      </div>
    </div>
  );
}

// ── Flatline for workers that truly have zero history ────────────────
function FlatlineGraph({ isAlive }: { isAlive: boolean }) {
  const color = isAlive ? "#818cf8" : "#f87171";
  return (
    <div className="rounded-xl overflow-hidden bg-[#080b12] border border-white/[0.06]">
      <div style={{ height: 90 }} className="relative flex items-center justify-center">
        <svg viewBox="0 0 800 80" className="absolute inset-0 w-full h-full" preserveAspectRatio="none">
          {[0.25, 0.5, 0.75].map(r => (
            <line key={r} x1={0} y1={80 * r} x2={800} y2={80 * r}
              stroke="rgba(255,255,255,0.04)" strokeWidth="1" strokeDasharray="4 6" />
          ))}
          <line x1={6} y1={74} x2={794} y2={74}
            stroke={color} strokeWidth="1.5" strokeDasharray="6 5" strokeOpacity="0.4" />
        </svg>
        <span className="relative text-[11px] text-gray-600 bg-[#080b12]/80 px-3 py-1 rounded-full border border-white/5">
          No heartbeat data available
        </span>
      </div>
      <div className="flex items-center justify-center px-3 py-1.5 border-t border-white/[0.04] bg-white/[0.015]">
        {!isAlive && <span className="text-[10px] font-semibold text-red-400 uppercase tracking-widest">offline</span>}
      </div>
    </div>
  );
}

export default function WorkersPage() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchWorkers = useCallback(async () => {
    try {
      const res = await apiFetch("/api/stats/workers");
      if (res.ok) setWorkers(await res.json());
    } catch { /* not connected */ }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    fetchWorkers();
    const interval = setInterval(fetchWorkers, 10000);
    return () => clearInterval(interval);
  }, [fetchWorkers]);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-100 tracking-tight">Workers</h2>
          <p className="text-sm text-gray-400 mt-1">
            {workers.filter(w => w.isAlive).length} active · {workers.length} total
          </p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map(i => <div key={i} className="h-48 bg-white/5 rounded-2xl animate-pulse" />)}
        </div>
      ) : workers.length === 0 ? (
        <div className="bg-white/5 backdrop-blur-sm rounded-xl border border-white/10 p-12 text-center shadow-lg">
          <div className="text-5xl mb-4 opacity-50">⚙️</div>
          <p className="text-gray-400 font-medium">No workers registered. Start a worker process to begin processing jobs.</p>
        </div>
      ) : (
        <div className="grid gap-5">
          {workers.map(w => {
            const windowLabel = w.isAlive ? "last 30 min" : "last 24h";
            return (
              <div
                key={w.id}
                className={`rounded-2xl border p-5 transition-all shadow-xl group ${
                  w.isAlive
                    ? "bg-white/[0.03] border-white/10 shadow-indigo-500/5 hover:bg-white/[0.06]"
                    : "bg-red-500/[0.03] border-red-500/20 shadow-red-500/5 hover:bg-red-500/[0.06]"
                }`}
              >
                {/* Worker header */}
                <div className="flex items-start justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <div className={`relative w-3 h-3 rounded-full ${
                      w.isAlive
                        ? "bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.9)]"
                        : "bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.9)]"
                    }`}>
                      {w.isAlive && (
                        <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-75" />
                      )}
                    </div>
                    <div>
                      <div className="font-bold text-base text-gray-100 group-hover:text-indigo-300 transition-colors">
                        {w.hostname || w.id.slice(0, 12)}
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        PID {w.pid || "unknown"}{w.version && ` · v${w.version}`}
                      </div>
                    </div>
                  </div>
                  <div className="text-right text-xs text-gray-500 bg-black/30 rounded-xl px-3 py-2 border border-white/5">
                    <div className="mb-0.5">
                      Started <span className="text-gray-300">{new Date(w.startedAt).toLocaleString()}</span>
                    </div>
                    <div className={`font-semibold ${w.isAlive ? "text-emerald-400" : "text-red-400"}`}>
                      Last heartbeat {formatRelativeTime(w.lastHeartbeat)}
                    </div>
                  </div>
                </div>

                {/* Stats row */}
                <div className="grid grid-cols-3 gap-3 mb-5">
                  {[
                    { label: "Active", value: w.activeJobs, color: "text-indigo-400", bg: "bg-indigo-500/5 border-indigo-500/10" },
                    { label: "Completed", value: w.completedJobs, color: "text-emerald-400", bg: "bg-emerald-500/5 border-emerald-500/10" },
                    { label: "Failed", value: w.failedJobs, color: "text-red-400", bg: "bg-red-500/5 border-red-500/10" },
                  ].map(({ label, value, color, bg }) => (
                    <div key={label} className={`rounded-xl border p-3 text-center ${bg}`}>
                      <div className={`text-2xl font-bold ${color}`}>{value}</div>
                      <div className="text-[10px] text-gray-500 uppercase tracking-widest font-semibold mt-0.5">{label}</div>
                    </div>
                  ))}
                </div>

                {/* Heartbeat graph — always shown */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-widest">
                      Heartbeat ({windowLabel})
                    </span>
                    {!w.isAlive && (
                      <span className="text-[10px] font-semibold text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full uppercase tracking-widest">
                        ● Dead
                      </span>
                    )}
                  </div>
                  {w.recentHeartbeats.length > 1 ? (
                    <HeartbeatGraph
                      heartbeats={w.recentHeartbeats}
                      isAlive={w.isAlive}
                      label={w.id}
                    />
                  ) : (
                    <FlatlineGraph isAlive={w.isAlive} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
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
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
