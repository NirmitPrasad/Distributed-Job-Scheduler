"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { getAuthToken, getCachedUser, isAdmin, logout } from "@/lib/api";
import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [userEmail, setUserEmail] = useState("");

  useEffect(() => {
    if (pathname === "/login") {
      setReady(true);
      return;
    }
    getAuthToken().then(token => {
      if (!token) {
        router.push("/login");
        return;
      }
      setAuthenticated(true);
      setAdmin(isAdmin());
      const user = getCachedUser();
      setUserEmail(user?.email || "");
      setReady(true);
    });
  }, [pathname, router]);

  if (pathname === "/login") {
    return (
      <html lang="en">
        <body>{children}</body>
      </html>
    );
  }

  if (!ready) {
    return (
      <html lang="en">
        <body>
          <div className="min-h-screen flex items-center justify-center">
            <div className="text-gray-400 text-sm animate-pulse">Loading...</div>
          </div>
        </body>
      </html>
    );
  }

  if (!authenticated) return null;

  return (
    <html lang="en">
      <head>
        <title>NexusQueue — Distributed Job Scheduler</title>
        <meta name="description" content="Production-inspired distributed job scheduling platform" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="shortcut icon" href="/favicon.svg" />
      </head>
      <body>
        <div className="min-h-screen">
          <header className="bg-[#0B0F19]/70 backdrop-blur-md border-b border-white/10 px-6 py-3 sticky top-0 z-50">
            <div className="max-w-7xl mx-auto flex items-center justify-between">
              <div className="flex items-center gap-4">
                <a href="/" className="flex items-center gap-2 group">
                  <div className="w-7 h-7 bg-gradient-to-br from-indigo-500 to-emerald-500 rounded-lg flex items-center justify-center shadow-lg shadow-indigo-500/20 group-hover:shadow-emerald-500/30 transition-shadow">
                    <span className="text-white text-xs font-bold">N</span>
                  </div>
                  <span className="text-lg font-bold text-gray-100">NexusQueue</span>
                </a>
                <nav className="flex items-center gap-1 ml-4">
                  <NavLink href="/" label="Dashboard" currentPath={pathname} />
                  <NavLink href="/queues" label="Queues" currentPath={pathname} />
                  <NavLink href="/jobs" label="Jobs" currentPath={pathname} />
                  {admin && <NavLink href="/workers" label="Workers" currentPath={pathname} />}
                  <NavLink href="/dlq" label="Dead Letter" currentPath={pathname} />
                </nav>
              </div>
              <div className="flex items-center gap-3">
                <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${admin ? "bg-purple-500/10 text-purple-400 border-purple-500/20" : "bg-indigo-500/10 text-indigo-400 border-indigo-500/20"}`}>
                  {admin ? "Admin" : "User"}
                </span>
                {authenticated && (
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5 text-xs text-gray-500">
                      <div className="w-1.5 h-1.5 rounded-full bg-green-500 shadow-[0_0_6px_rgba(34,197,94,0.8)]" />
                      <span>{userEmail}</span>
                    </div>
                    <button
                      onClick={logout}
                      className="flex items-center gap-1.5 text-xs font-semibold text-red-400 hover:text-white bg-red-500/10 hover:bg-red-500 border border-red-500/30 hover:border-red-500 rounded-lg px-3 py-1.5 transition-all duration-200 shadow-sm hover:shadow-red-500/30 hover:shadow-md"
                      title="Sign out"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                        <polyline points="16 17 21 12 16 7" />
                        <line x1="21" y1="12" x2="9" y2="12" />
                      </svg>
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>
          <main className="max-w-7xl mx-auto px-6 py-6">
            <AnimatePresence mode="wait">
              <motion.div
                key={pathname}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.25, ease: "easeOut" }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </body>
    </html>
  );
}

function NavLink({ href, label, currentPath }: { href: string; label: string; currentPath: string }) {
  const isActive = currentPath === href || (href !== "/" && currentPath.startsWith(href));
  
  return (
    <Link
      href={href}
      className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all duration-300 relative ${
        isActive 
          ? "text-indigo-300 bg-indigo-500/10" 
          : "text-gray-400 hover:text-gray-100 hover:bg-white/5"
      }`}
    >
      {label}
      {isActive && (
        <motion.div
          layoutId="navbar-indicator"
          className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.8)]"
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
        />
      )}
    </Link>
  );
}
