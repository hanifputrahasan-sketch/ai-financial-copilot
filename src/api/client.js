// Client HTTP async untuk backend Rust (Axum).
// Menyisipkan header `Authorization: Bearer <access_token>` dari Supabase Auth session
// dan menerjemahkan error JSON `AppError` (termasuk 401, 409, dan 429 + Retry-After).
import { API_BASE_URL, getAccessToken } from "./supabase.js";

export class ApiError extends Error {
  constructor({ status, errorCode, message, requestId = null, retryAfterSecs = null }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errorCode = errorCode;
    this.requestId = requestId;
    this.retryAfterSecs = retryAfterSecs;
  }
}

export function parseRetryAfterHeader(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.max(1, Math.ceil((dateMs - Date.now()) / 1000));
  }
  return null;
}

export function normalizeApiError(status, payload, retryAfterHeader = null) {
  const retryAfterSecs = parseRetryAfterHeader(retryAfterHeader);
  const errorCode =
    (payload && typeof payload.error_code === "string" && payload.error_code) ||
    `HTTP_${status || 0}`;
  const requestId =
    payload && typeof payload.request_id === "string" ? payload.request_id : null;

  let message =
    payload && typeof payload.message === "string" && payload.message.trim()
      ? payload.message.trim()
      : "";

  if (!message) {
    if (status === 401) {
      message = "Sesi Anda telah berakhir atau belum login. Silakan masuk kembali.";
    } else if (status === 409) {
      message = "Permintaan bertentangan dengan kondisi data saat ini.";
    } else if (status === 429) {
      message = retryAfterSecs
        ? `Terlalu banyak permintaan. Silakan coba lagi dalam ${retryAfterSecs} detik.`
        : "Terlalu banyak permintaan. Silakan coba lagi beberapa saat.";
    } else if (status >= 500) {
      message = "Terjadi kesalahan pada server. Silakan coba lagi.";
    } else {
      message = "Permintaan gagal diproses.";
    }
  }

  return new ApiError({ status, errorCode, message, requestId, retryAfterSecs });
}

let unauthorizedHandler = null;
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === "function" ? fn : null;
}

/**
 * Buat HTTP client yang dapat diinjeksi `fetchImpl` dan `getToken` (memudahkan unit test).
 */
export function createApiClient({
  baseUrl = API_BASE_URL,
  getToken = getAccessToken,
  fetchImpl = (...args) => globalThis.fetch(...args),
  onUnauthorized = () => unauthorizedHandler?.(),
} = {}) {
  const normalizedBase = (baseUrl || "").replace(/\/+$/, "");

  async function request(path, { method = "GET", body, headers = {}, skipAuth = false, signal } = {}) {
    if (!normalizedBase) {
      throw new ApiError({
        status: 0,
        errorCode: "API_NOT_CONFIGURED",
        message: "VITE_API_URL belum dikonfigurasi pada .env.local frontend.",
      });
    }

    const finalHeaders = {
      Accept: "application/json",
      ...headers,
    };

    if (!skipAuth) {
      const token = await getToken();
      if (!token) {
        onUnauthorized();
        throw new ApiError({
          status: 401,
          errorCode: "MISSING_ACCESS_TOKEN",
          message: "Sesi login tidak ditemukan. Silakan masuk kembali.",
        });
      }
      finalHeaders.Authorization = `Bearer ${token}`;
    }

    let requestBody = body;
    if (body !== undefined && body !== null && !(body instanceof FormData)) {
      if (!finalHeaders["Content-Type"]) {
        finalHeaders["Content-Type"] = "application/json";
      }
      requestBody = typeof body === "string" ? body : JSON.stringify(body);
    }

    const url = `${normalizedBase}${path.startsWith("/") ? path : `/${path}`}`;
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers: finalHeaders,
        body: requestBody,
        signal,
      });
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      throw new ApiError({
        status: 0,
        errorCode: "NETWORK_ERROR",
        message: "Tidak dapat terhubung ke server backend. Pastikan server sedang berjalan.",
      });
    }

    const contentType = response.headers?.get?.("content-type") || "";
    let payload = null;
    if (response.status !== 204) {
      const rawText = await response.text();
      if (rawText) {
        if (contentType.includes("application/json") || rawText.trim().startsWith("{") || rawText.trim().startsWith("[")) {
          try {
            payload = JSON.parse(rawText);
          } catch {
            payload = null;
          }
        }
      }
    }

    if (!response.ok) {
      const retryAfter = response.headers?.get?.("retry-after") ?? null;
      const apiErr = normalizeApiError(response.status, payload, retryAfter);
      if (response.status === 401 && !skipAuth) {
        onUnauthorized();
      }
      throw apiErr;
    }

    return payload;
  }

  return {
    request,
    get: (path, opts) => request(path, { ...opts, method: "GET" }),
    post: (path, body, opts) => request(path, { ...opts, method: "POST", body }),
    patch: (path, body, opts) => request(path, { ...opts, method: "PATCH", body }),
    put: (path, body, opts) => request(path, { ...opts, method: "PUT", body }),
    del: (path, opts) => request(path, { ...opts, method: "DELETE" }),
  };
}

export const apiClient = createApiClient();
