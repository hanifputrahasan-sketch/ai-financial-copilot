import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  authApi,
  getEnvConfigStatus,
  setUnauthorizedHandler,
  subscribeEvents,
  supabase,
} from "../../api/index.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const envStatus = useMemo(() => getEnvConfigStatus(), []);
  const [status, setStatus] = useState(() => (envStatus.configured ? "loading" : "unconfigured"));
  const [demoPreview, setDemoPreview] = useState(false);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null); // { user, business }
  const [authError, setAuthError] = useState("");
  const [sseStatus, setSseStatus] = useState("disconnected");
  const [lastEvent, setLastEvent] = useState(null);
  const eventSubscribersRef = useRef(new Set());

  const loadBackendProfile = useCallback(async () => {
    setAuthError("");
    try {
      const data = await authApi.getMe();
      setProfile(data);
      setStatus("authenticated");
      return data;
    } catch (err) {
      if (err?.status === 404 || err?.errorCode === "PROFILE_NOT_FOUND") {
        setProfile(null);
        setStatus("needs_onboarding");
        return null;
      }
      if (err?.status === 401) {
        setProfile(null);
        setSession(null);
        setStatus("unauthenticated");
        setAuthError(err.message);
        return null;
      }
      setAuthError(err?.message || "Gagal memuat profil dari server backend.");
      setStatus("backend_error");
      return null;
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setProfile(null);
      setAuthError("Sesi Anda telah berakhir. Silakan masuk kembali.");
      setStatus(envStatus.configured ? "unauthenticated" : "unconfigured");
    });
    return () => setUnauthorizedHandler(null);
  }, [envStatus.configured]);

  useEffect(() => {
    if (!envStatus.configured || !supabase) {
      setStatus("unconfigured");
      return;
    }

    let cancelled = false;
    supabase.auth.getSession().then(async ({ data, error }) => {
      if (cancelled) return;
      if (error || !data?.session) {
        setSession(null);
        setProfile(null);
        setStatus("unauthenticated");
        return;
      }
      setSession(data.session);
      await loadBackendProfile();
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (cancelled) return;
      setSession(nextSession);
      if (event === "SIGNED_OUT" || !nextSession) {
        setProfile(null);
        setSseStatus("disconnected");
        setStatus("unauthenticated");
      } else if (event === "SIGNED_IN") {
        setDemoPreview(false);
        await loadBackendProfile();
      }
    });

    return () => {
      cancelled = true;
      listener?.subscription?.unsubscribe?.();
    };
  }, [envStatus.configured, loadBackendProfile]);

  // Buka SSE streaming dengan header Authorization: Bearer hanya saat terautentikasi penuh.
  useEffect(() => {
    if (status !== "authenticated" || !session?.access_token) {
      setSseStatus("disconnected");
      return;
    }

    const close = subscribeEvents({
      onEvent: (ev) => {
        setLastEvent(ev);
        eventSubscribersRef.current.forEach((cb) => {
          try {
            cb(ev);
          } catch {
            // Jangan biarkan listener tunggal memutus stream SSE.
          }
        });
      },
      onStatusChange: (next) => setSseStatus(next),
    });

    return close;
  }, [status, session?.access_token]);

  const signIn = useCallback(async (email, password) => {
    if (!supabase) {
      throw new Error("Supabase Auth belum dikonfigurasi pada .env.local.");
    }
    setAuthError("");
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    setSession(data.session);
    setDemoPreview(false);
    await loadBackendProfile();
    return data;
  }, [loadBackendProfile]);

  const signUp = useCallback(async (email, password) => {
    if (!supabase) {
      throw new Error("Supabase Auth belum dikonfigurasi pada .env.local.");
    }
    setAuthError("");
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw new Error(error.message);
    if (data.session) {
      setSession(data.session);
      setDemoPreview(false);
      await loadBackendProfile();
    }
    return data;
  }, [loadBackendProfile]);

  const signOut = useCallback(async () => {
    setAuthError("");
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setProfile(null);
    setDemoPreview(false);
    setSseStatus("disconnected");
    setStatus(envStatus.configured ? "unauthenticated" : "unconfigured");
  }, [envStatus.configured]);

  const completeOnboarding = useCallback(async (payload) => {
    const data = await authApi.onboard(payload);
    setProfile(data);
    setStatus("authenticated");
    return data;
  }, []);

  const refreshProfile = useCallback(async () => {
    const data = await authApi.getProfile();
    setProfile(data);
    return data;
  }, []);

  const updateProfile = useCallback(async (payload) => {
    const data = await authApi.updateProfile(payload);
    setProfile(data);
    return data;
  }, []);

  const updatePassword = useCallback(async (newPassword) => {
    if (!supabase) {
      throw new Error("Supabase Auth belum dikonfigurasi.");
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
  }, []);

  const subscribeSse = useCallback((listener) => {
    eventSubscribersRef.current.add(listener);
    return () => eventSubscribersRef.current.delete(listener);
  }, []);

  const value = useMemo(
    () => ({
      envStatus,
      status,
      demoPreview,
      enterDemoPreview: () => setDemoPreview(true),
      exitDemoPreview: () => setDemoPreview(false),
      session,
      userEmail: session?.user?.email || "",
      profile,
      authError,
      sseStatus,
      lastEvent,
      subscribeSse,
      signIn,
      signUp,
      signOut,
      retryProfile: loadBackendProfile,
      completeOnboarding,
      refreshProfile,
      updateProfile,
      updatePassword,
    }),
    [
      envStatus,
      status,
      demoPreview,
      session,
      profile,
      authError,
      sseStatus,
      lastEvent,
      subscribeSse,
      signIn,
      signUp,
      signOut,
      loadBackendProfile,
      completeOnboarding,
      refreshProfile,
      updateProfile,
      updatePassword,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth harus dipakai di dalam <AuthProvider>.");
  }
  return ctx;
}
