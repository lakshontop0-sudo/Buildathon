import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authService } from "../services/authService.js";
import { onSessionExpired, readSession } from "../services/api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [profile, setProfile] = useState(null);
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);

  // Restore the session on load: tokens may still be valid in sessionStorage.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!readSession()?.accessToken) { setBooting(false); return; }
      try {
        const me = await authService.me();
        if (!cancelled) { setUser({ id: me.id, email: me.email }); setProfile(me.profile); }
      } catch {
        if (!cancelled) { setUser(null); setProfile(null); }
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // A failed refresh anywhere in the app signs the user out cleanly.
  useEffect(() => onSessionExpired(() => { setUser(null); setProfile(null); }), []);

  const login = useCallback(async (credentials) => {
    const data = await authService.login(credentials);
    setUser(data.user);
    setProfile(data.profile);
    return data;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await authService.register(payload);
    if (data.session && data.profile) {
      setUser(data.user);
      setProfile(data.profile);
    }
    return data;
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    setUser(null);
    setProfile(null);
  }, []);

  const value = useMemo(
    () => ({
      user, profile, booting,
      role: profile?.role ?? null,
      timezone: profile?.timezone || "Asia/Kolkata",
      isPatient: profile?.role === "patient",
      isCaregiver: profile?.role === "caregiver",
      isAdmin: profile?.role === "admin",
      isAuthenticated: Boolean(profile),
      login, register, logout,
      refreshProfile: async () => {
        const me = await authService.me();
        setProfile(me.profile);
        setUser({ id: me.id, email: me.email });
        return me.profile;
      },
    }),
    [user, profile, booting, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
};
