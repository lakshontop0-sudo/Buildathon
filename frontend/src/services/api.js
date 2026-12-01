/**
 * The single place that talks HTTP.
 *
 * Rules this file enforces so no page has to think about them:
 *  - every authenticated request carries `Authorization: Bearer <accessToken>`
 *  - a 401 triggers exactly one refresh, then the original request is retried
 *  - a refresh that fails clears the session and tells the app to sign out
 *  - every failure becomes an ApiError with the backend's `error.code`,
 *    `error.message` and `details`, so screens can react to 403/409/422 properly
 *  - network failures are reported as such instead of looking like a server bug
 */

const BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
const STORAGE_KEY = "medtrack.session";

export class ApiError extends Error {
  constructor(message, { status = 0, code = "ERROR", details = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
  get isAuth() { return this.status === 401; }
  get isForbidden() { return this.status === 403; }
  get isNotFound() { return this.status === 404; }
  get isInvalidState() { return this.status === 422; }
  /** Field-level messages, as `{ field: "message" }`, for form error display. */
  get fieldErrors() {
    if (!Array.isArray(this.details)) return {};
    return this.details.reduce((acc, d) => {
      if (!d?.path) return acc;
      acc[String(d.path).split(".").pop()] = d.message;
      return acc;
    }, {});
  }
}

/* ---------------------------------------------------------------- session */
// Tokens live in sessionStorage, not localStorage: they die with the tab, they
// are not shared across tabs, and there is no long-lived credential sitting on
// disk where a later XSS could lift it. Passwords are never stored anywhere.
export function readSession() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
export function writeSession(session) {
  try {
    if (session) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* private mode: session simply won't survive a reload */ }
}
export function clearSession() {
  writeSession(null);
}

const listeners = new Set();
export function onSessionExpired(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emitExpired() {
  listeners.forEach((fn) => { try { fn(); } catch { /* noop */ } });
}

/* ----------------------------------------------------------------- refresh */
let inFlightRefresh = null;

async function refreshSession() {
  const session = readSession();
  if (!session?.refreshToken) throw new ApiError("No session to refresh", { status: 401, code: "UNAUTHENTICATED" });
  if (!inFlightRefresh) {
    inFlightRefresh = (async () => {
      const res = await fetch(`${BASE}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      });
      if (!res.ok) {
        clearSession();
        emitExpired();
        throw new ApiError("Your session has expired. Please sign in again.", { status: 401, code: "UNAUTHENTICATED" });
      }
      const data = await res.json();
      const next = data.session ?? null;
      if (!next) {
        clearSession();
        emitExpired();
        throw new ApiError("Your session has expired. Please sign in again.", { status: 401, code: "UNAUTHENTICATED" });
      }
      writeSession(next);
      return next;
    })().finally(() => { inFlightRefresh = null; });
  }
  return inFlightRefresh;
}

/* ----------------------------------------------------------------- request */
function buildQuery(params) {
  if (!params) return "";
  const usable = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0)
  );
  if (!usable.length) return "";
  const qs = new URLSearchParams();
  usable.forEach(([k, v]) => qs.set(k, Array.isArray(v) ? v.join(",") : String(v)));
  return `?${qs.toString()}`;
}

async function request(path, { method = "GET", body, auth = true, retry = true, signal } = {}) {
  const headers = { Accept: "application/json" };
  const session = readSession();
  if (auth && session?.accessToken) headers.Authorization = `Bearer ${session.accessToken}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError(
      "Cannot reach the MEDTRACK server. Check that the backend is running and that VITE_API_BASE_URL points at it.",
      { code: "NETWORK_ERROR" }
    );
  }

  if (res.status === 401 && auth && retry) {
    await refreshSession();
    return request(path, { method, body, auth, retry: false, signal });
  }

  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }

  if (!res.ok) {
    if (res.status === 401 && auth) { clearSession(); emitExpired(); }
    const e = data?.error;
    throw new ApiError(e?.message || `Request failed (HTTP ${res.status})`, {
      status: res.status,
      code: e?.code || "HTTP_ERROR",
      details: e?.details ?? null,
    });
  }
  return data;
}

export const api = {
  get: (path, params, opts) => request(`${path}${buildQuery(params)}`, opts),
  post: (path, body, opts) => request(path, { method: "POST", body, ...opts }),
  put: (path, body, opts) => request(path, { method: "PUT", body, ...opts }),
  delete: (path, body, opts) => request(path, { method: "DELETE", body, ...opts }),
};

export const apiBaseUrl = BASE || "(same origin via dev proxy)";
export { buildQuery };
