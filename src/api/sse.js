// Helper SSE berbasis `fetch` streaming dengan header `Authorization: Bearer <jwt>`.
// TIDAK memakai `EventSource` dan TIDAK menaruh JWT di query string.
import { API_BASE_URL, getAccessToken } from "./supabase.js";

/**
 * Parser incremental untuk frame Server-Sent Events (`event:`, `data:`, komentar `: keep-alive`).
 * Mengembalikan fungsi `push(chunk)` yang memanggil `onEvent({ event, data })`.
 */
export function createSseParser(onEvent) {
  let buffer = "";
  let eventName = "message";
  let dataLines = [];

  const flush = () => {
    if (dataLines.length > 0) {
      const rawData = dataLines.join("\n");
      let parsed = rawData;
      try {
        parsed = JSON.parse(rawData);
      } catch {
        // Biarkan sebagai string bila bukan JSON.
      }
      onEvent({ event: eventName || "message", data: parsed });
    }
    eventName = "message";
    dataLines = [];
  };

  return {
    push(chunk) {
      buffer += chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      let newlineIdx;
      while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        if (line === "") {
          flush();
        } else if (line.startsWith(":")) {
          // Komentar / keep-alive SSE
        } else if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
    },
    end() {
      if (buffer.length > 0) {
        const rest = buffer;
        buffer = "";
        if (rest.startsWith("data:")) {
          dataLines.push(rest.slice(5).trimStart());
        }
      }
      flush();
    },
  };
}

/**
 * Membuka koneksi SSE `GET /api/events/stream` dengan header Bearer token.
 * Mengembalikan fungsi `close()` untuk membatalkan stream & reconnect loop.
 */
export function subscribeEvents({
  baseUrl = API_BASE_URL,
  getToken = getAccessToken,
  fetchImpl = (...args) => globalThis.fetch(...args),
  onEvent,
  onStatusChange,
  onError,
  initialRetryMs = 1500,
  maxRetryMs = 15000,
} = {}) {
  const normalizedBase = (baseUrl || "").replace(/\/+$/, "");
  let closed = false;
  let activeController = null;
  let retryTimer = null;
  let retryMs = initialRetryMs;

  const emitStatus = (status) => onStatusChange?.(status);

  const scheduleReconnect = () => {
    if (closed) return;
    emitStatus("reconnecting");
    const delay = retryMs;
    retryMs = Math.min(maxRetryMs, retryMs * 2);
    retryTimer = setTimeout(connect, delay);
  };

  async function connect() {
    if (closed || !normalizedBase) {
      emitStatus("disconnected");
      return;
    }

    const token = await getToken();
    if (closed) return;
    if (!token) {
      emitStatus("disconnected");
      return;
    }

    const controller = new AbortController();
    activeController = controller;
    emitStatus("connecting");

    try {
      const response = await fetchImpl(`${normalizedBase}/api/events/stream`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "text/event-stream",
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        onError?.({ status: response.status, message: `SSE gagal (HTTP ${response.status}).` });
        if (response.status === 401 || response.status === 403) {
          emitStatus("disconnected");
          return;
        }
        scheduleReconnect();
        return;
      }

      if (!response.body || typeof response.body.getReader !== "function") {
        emitStatus("disconnected");
        return;
      }

      emitStatus("connected");
      retryMs = initialRetryMs;

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      const parser = createSseParser((ev) => onEvent?.(ev));

      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
      parser.push(decoder.decode());
      parser.end();

      if (!closed) scheduleReconnect();
    } catch (err) {
      if (closed || err?.name === "AbortError") return;
      onError?.({ status: 0, message: err?.message || "Koneksi SSE terputus." });
      scheduleReconnect();
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
    }
  }

  connect();

  return () => {
    closed = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    emitStatus("disconnected");
  };
}
