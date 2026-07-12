const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

let cachedToken: string | null = null;
let cachedUser: { id: string; email: string; name: string; role: "ADMIN" | "USER" } | null = null;

export function getCachedUser() {
  if (cachedUser) return cachedUser;
  if (typeof window !== "undefined") {
    const stored = sessionStorage.getItem("codity_session_user");
    if (stored) {
      try { cachedUser = JSON.parse(stored); } catch { /* ignore */ }
    }
  }
  return cachedUser;
}

export function getUserRole(): "ADMIN" | "USER" {
  return getCachedUser()?.role ?? "USER";
}

export function isAdmin(): boolean {
  return getUserRole() === "ADMIN";
}

export function logout() {
  cachedToken = null;
  cachedUser = null;
  sessionStorage.removeItem("codity_session_token");
  sessionStorage.removeItem("codity_session_user");
  // Also clean up old localStorage just in case
  localStorage.removeItem("codity_token");
  localStorage.removeItem("codity_user");
  window.location.href = "/login";
}

export async function loginUser(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${API_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data?.error?.message || "Invalid credentials" };
    }
    const data = await res.json();
    cachedToken = data.accessToken;
    cachedUser = data.user;
    if (typeof window !== "undefined") {
      sessionStorage.setItem("codity_session_token", data.accessToken);
      sessionStorage.setItem("codity_session_user", JSON.stringify(data.user));
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not connect to API" };
  }
}

export async function getAuthToken(): Promise<string> {
  if (cachedToken) return cachedToken;
  if (typeof window !== "undefined") {
    const stored = sessionStorage.getItem("codity_session_token");
    if (stored) {
      cachedToken = stored;
      return stored;
    }
  }
  return "";
}

export async function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const token = await getAuthToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (res.status === 401 && typeof window !== "undefined" && window.location.pathname !== "/login") {
    logout();
  }

  return res;
}

export function getWsUrl(): string {
  return API_URL.replace(/^http/, "ws");
}
