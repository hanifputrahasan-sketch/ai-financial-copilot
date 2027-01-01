// Inisialisasi Supabase Auth client (HANYA untuk sesi autentikasi).
// DILARANG melakukan query tabel DB langsung dari frontend — semua akses data lewat backend Rust API.
import { createClient } from "@supabase/supabase-js";

function readViteEnv(name) {
  if (typeof import.meta !== "undefined" && import.meta.env && typeof import.meta.env[name] === "string") {
    return import.meta.env[name].trim();
  }
  return "";
}

export const API_BASE_URL = readViteEnv("VITE_API_URL").replace(/\/+$/, "");
export const SUPABASE_URL = readViteEnv("VITE_SUPABASE_URL").replace(/\/+$/, "");
export const SUPABASE_ANON_KEY = readViteEnv("VITE_SUPABASE_ANON_KEY");

export function getEnvConfigStatus() {
  const missing = [];
  if (!API_BASE_URL) missing.push("VITE_API_URL");
  if (!SUPABASE_URL) missing.push("VITE_SUPABASE_URL");
  if (!SUPABASE_ANON_KEY) missing.push("VITE_SUPABASE_ANON_KEY");
  return {
    configured: missing.length === 0,
    missing,
    apiBaseUrl: API_BASE_URL,
  };
}

export const supabase =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
        },
      })
    : null;

export async function getAccessToken() {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error || !data?.session?.access_token) return null;
  return data.session.access_token;
}
