// Modul API untuk autentikasi, onboarding, dan profil bisnis/pengguna.
import { apiClient } from "./client.js";

export function createAuthApi(client = apiClient) {
  return {
    getMe: (opts) => client.get("/api/auth/me", opts),
    onboard: (payload, opts) => client.post("/api/onboarding", payload, opts),
    getProfile: (opts) => client.get("/api/profile", opts),
    updateProfile: (payload, opts) => client.patch("/api/profile", payload, opts),
  };
}

export const authApi = createAuthApi();
