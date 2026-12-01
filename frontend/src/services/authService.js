import { api, readSession, writeSession, clearSession } from "./api.js";

export const authService = {
  async register({ email, password, fullName, role, timezone }) {
    const data = await api.post("/api/auth/register", { email, password, fullName, role, timezone }, { auth: false });
    if (data.session) writeSession(data.session);
    return data; // { session|null, user, profile, emailConfirmationRequired }
  },

  async login({ email, password }) {
    const data = await api.post("/api/auth/login", { email, password }, { auth: false });
    if (data.session) writeSession(data.session);
    return data;
  },

  async me() {
    return api.get("/api/auth/me");
  },

  async logout() {
    try { await api.post("/api/auth/logout", undefined); } catch { /* token may already be dead */ }
    clearSession();
  },

  hasSession() {
    return Boolean(readSession()?.accessToken);
  },

  // Forgot password has no backend endpoint yet — see the UI note on that screen.
};
