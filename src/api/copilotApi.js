// Modul API AI Co-Pilot Chat (read-only agent di backend, /api/copilot/chat).
import { apiClient } from "./client.js";

export const MAX_COPILOT_MESSAGE_LENGTH = 2000;

function buildQuery(params) {
  const sp = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      sp.set(k, String(v).trim());
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export function buildChatMessagePayload(rawMessage) {
  const message = String(rawMessage ?? "").trim();
  if (!message) {
    throw new Error("Pesan chat tidak boleh kosong.");
  }
  if (message.length > MAX_COPILOT_MESSAGE_LENGTH) {
    throw new Error(`Panjang pesan maksimal ${MAX_COPILOT_MESSAGE_LENGTH} karakter.`);
  }
  return { message };
}

export function createCopilotApi(client = apiClient) {
  return {
    listMessages: ({ limit } = {}, opts) =>
      client.get(`/api/copilot/chat${buildQuery({ limit })}`, opts),
    sendMessage: (message, opts) =>
      client.post("/api/copilot/chat", buildChatMessagePayload(message), opts),
  };
}

export const copilotApi = createCopilotApi();
