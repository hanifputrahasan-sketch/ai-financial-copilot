// Modul API Margin Alerts & Action Proposals (/api/alerts).
// Seluruh nominal uang dan persentase wajib berupa string desimal (backend menolak float JSON pada override_payload).
import { apiClient } from "./client.js";
import { normalizeDecimalString } from "./money.js";

export const ALERT_STATUSES = Object.freeze(["OPEN", "RESOLVED", "DISMISSED"]);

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

/**
 * Validasi rekursif agar tidak ada angka floating-point non-integer di override_payload
 * (sesuai `reject_float_fields` di backend margin_copilot/service.rs).
 */
export function assertNoFloatNumbers(value, path = "override_payload") {
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new Error(`${path} tidak boleh memuat angka floating-point JSON; gunakan string desimal.`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoFloatNumbers(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === "object") {
    Object.entries(value).forEach(([k, v]) => assertNoFloatNumbers(v, `${path}.${k}`));
  }
}

export function buildApproveProposalPayload(input = {}) {
  const payload = {};

  if (input.override_payload !== undefined && input.override_payload !== null) {
    assertNoFloatNumbers(input.override_payload, "override_payload");
    payload.override_payload = input.override_payload;
  }

  if (
    input.supplier_discount_pct !== undefined &&
    input.supplier_discount_pct !== null &&
    String(input.supplier_discount_pct).trim() !== ""
  ) {
    const disc = normalizeDecimalString(input.supplier_discount_pct);
    if (disc === null || disc.startsWith("-")) {
      throw new Error("supplier_discount_pct harus berupa angka desimal string >= 0 dan < 100.");
    }
    const [intPart] = disc.split(".");
    // `normalizeDecimalString` sudah menghapus nol di depan dan menolak tanda minus;
    // panjang bagian bulat > 2 berarti nilai >= 100.
    if (intPart.length > 2) {
      throw new Error("supplier_discount_pct harus berada di rentang [0, 100).");
    }
    payload.supplier_discount_pct = disc;
  }

  if (
    input.resolution_note !== undefined &&
    input.resolution_note !== null &&
    String(input.resolution_note).trim() !== ""
  ) {
    payload.resolution_note = String(input.resolution_note).trim();
  }

  return payload;
}

/**
 * Buat tautan wa.me manual (tidak pernah mengirim pesan otomatis).
 * `phone` opsional (mis. dari supplier_wa bahan baku); jika kosong tetap valid sebagai share text manual.
 */
export function buildManualWaUrl(message, phone = "") {
  const text = String(message || "").trim();
  if (!text) return "";
  const digits = String(phone || "").replace(/[^\d]/g, "");
  const normalizedPhone = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  const base = normalizedPhone ? `https://wa.me/${normalizedPhone}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(text)}`;
}

export function createAlertsApi(client = apiClient) {
  return {
    listAlerts: ({ status, limit } = {}, opts) =>
      client.get(`/api/alerts${buildQuery({ status, limit })}`, opts),
    getAlert: (id, opts) =>
      client.get(`/api/alerts/${encodeURIComponent(id)}`, opts),
    dismissAlert: (id, opts) =>
      client.post(`/api/alerts/${encodeURIComponent(id)}/dismiss`, undefined, opts),
    approveProposal: (alertId, proposalId, input = {}, opts) =>
      client.post(
        `/api/alerts/${encodeURIComponent(alertId)}/proposals/${encodeURIComponent(proposalId)}/approve`,
        buildApproveProposalPayload(input),
        opts
      ),
    rejectProposal: (alertId, proposalId, opts) =>
      client.post(
        `/api/alerts/${encodeURIComponent(alertId)}/proposals/${encodeURIComponent(proposalId)}/reject`,
        undefined,
        opts
      ),
  };
}

export const alertsApi = createAlertsApi();
