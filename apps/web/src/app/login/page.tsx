"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { loginUser } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const result = await loginUser(email, password);
    setLoading(false);
    if (result.ok) {
      router.push("/");
    } else {
      setError(result.error || "Login failed");
    }
  }

  function quickLogin(quickEmail: string) {
    setEmail(quickEmail);
    setPassword("password123");
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex items-start justify-center pt-[4vh] relative">
      {/* Background glowing orbs */}
      <div className="absolute top-1/4 left-1/4 w-[55vw] h-[55vw] bg-indigo-600/20 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-[55vw] h-[55vw] bg-emerald-600/10 rounded-full blur-[120px] pointer-events-none" />

      {/* Card wrapper — grows to fill vertical space */}
      <div
        className="relative z-10 w-full flex flex-col"
        style={{ maxWidth: "min(520px, 92vw)", height: "min(90vh, 700px)" }}
      >
        {/* Brand header */}
        <div className="text-center" style={{ marginBottom: "clamp(10px,2vh,20px)", paddingTop: "0" }}>
          <h1 className="font-bold text-gray-100" style={{ fontSize: "clamp(32px,6vh,52px)", letterSpacing: "-0.5px" }}>NexusQueue</h1>
          <p className="text-gray-400 mt-2" style={{ fontSize: "clamp(15px,2.4vh,20px)" }}>Distributed Job Scheduler</p>
        </div>

        {/* Main card — flex-1 so it fills remaining height */}
        <div
          className="flex-1 w-full bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl flex flex-col justify-between"
          style={{ padding: "clamp(24px,5vh,48px) clamp(24px,4vw,44px)" }}
        >
          <div>
            <h2 className="font-semibold text-gray-100" style={{ fontSize: "clamp(16px,2.5vh,22px)", marginBottom: "clamp(18px,4vh,32px)" }}>
              Sign in
            </h2>

            {error && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg px-4 py-3 mb-5" style={{ fontSize: "clamp(12px,1.6vh,14px)" }}>
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "clamp(14px,3vh,24px)" }}>
              <div>
                <label className="block font-medium text-gray-300" style={{ fontSize: "clamp(12px,1.7vh,15px)", marginBottom: "clamp(6px,1vh,10px)" }}>
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full bg-black/20 border border-white/10 rounded-xl text-gray-100 placeholder-gray-500 focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 outline-none transition-all"
                  style={{ padding: "clamp(11px,1.8vh,16px) 18px", fontSize: "clamp(13px,1.8vh,16px)" }}
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <label className="block font-medium text-gray-300" style={{ fontSize: "clamp(12px,1.7vh,15px)", marginBottom: "clamp(6px,1vh,10px)" }}>
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full bg-black/20 border border-white/10 rounded-xl text-gray-100 placeholder-gray-500 focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 outline-none transition-all"
                  style={{ padding: "clamp(11px,1.8vh,16px) 18px", fontSize: "clamp(13px,1.8vh,16px)" }}
                  placeholder="••••••••"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-indigo-500 to-emerald-500 hover:from-indigo-600 hover:to-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl shadow-lg shadow-indigo-500/25 transition-all"
                style={{ padding: "clamp(12px,2vh,18px) 16px", fontSize: "clamp(13px,1.8vh,16px)", marginTop: "clamp(4px,0.8vh,8px)" }}
              >
                {loading ? "Signing in…" : "Sign in"}
              </button>
            </form>
          </div>

          {/* Quick login — pinned to bottom of card */}
          <div style={{ marginTop: "clamp(18px,3vh,32px)", paddingTop: "clamp(16px,2.5vh,24px)", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
            <p className="text-gray-500 text-center" style={{ fontSize: "clamp(11px,1.5vh,13px)", marginBottom: "clamp(10px,1.8vh,16px)" }}>
              Quick login with demo accounts:
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => quickLogin("admin@system.com")}
                className="flex-1 bg-black/20 border border-white/5 hover:border-white/20 hover:bg-white/5 text-gray-300 font-medium rounded-xl transition-all text-left group"
                style={{ padding: "clamp(10px,1.8vh,16px) clamp(12px,2vw,18px)", fontSize: "clamp(11px,1.5vh,14px)" }}
              >
                <div className="font-semibold text-gray-200 group-hover:text-indigo-400 transition-colors">Admin</div>
                <div className="text-gray-500 mt-1" style={{ fontSize: "clamp(10px,1.3vh,12px)" }}>admin@system.com</div>
              </button>
              <button
                type="button"
                onClick={() => quickLogin("developer@project.com")}
                className="flex-1 bg-black/20 border border-white/5 hover:border-white/20 hover:bg-white/5 text-gray-300 font-medium rounded-xl transition-all text-left group"
                style={{ padding: "clamp(10px,1.8vh,16px) clamp(12px,2vw,18px)", fontSize: "clamp(11px,1.5vh,14px)" }}
              >
                <div className="font-semibold text-gray-200 group-hover:text-emerald-400 transition-colors">Developer</div>
                <div className="text-gray-500 mt-1" style={{ fontSize: "clamp(10px,1.3vh,12px)" }}>developer@project.com</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
