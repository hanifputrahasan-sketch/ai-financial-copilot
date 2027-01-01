// Modul API antrean review staging (/api/staging) dan input transaksi manual (/api/staging/manual).
// Semua nominal uang & kuantitas dikirim/diterima sebagai string desimal (tanpa float JS).
import { apiClient } from "./client.js";
import { normalizeDecimalString } from "./money.js";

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

function isPositiveDecimal(str) {
  return str !== null && !str.startsWith("-") && !/^0+(\.0+)?$/.test(str);
}

export function buildManualStagingPayload(input) {
  const txDate = String(input?.tx_date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate)) {
    throw new Error("tx_date wajib berformat YYYY-MM-DD.");
  }

  const direction = String(input?.direction || "").trim().toUpperCase();
  if (direction !== "INCOME" && direction !== "EXPENSE") {
    throw new Error("direction wajib bernilai INCOME atau EXPENSE.");
  }

  const amount = normalizeDecimalString(input?.amount);
  if (!isPositiveDecimal(amount)) {
    throw new Error("amount harus berupa nominal positif lebih besar dari 0.");
  }

  const category = String(input?.category || "").trim();
  if (!category) {
    throw new Error("category wajib diisi.");
  }

  const payload = {
    tx_date: txDate,
    direction,
    amount,
    category,
  };

  for (const key of ["description", "merchant_name", "notes", "payment_method", "ingredient_id"]) {
    const raw = input?.[key];
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
      payload[key] = String(raw).trim();
    }
  }

  if (input?.qty !== undefined && input?.qty !== null && String(input.qty).trim() !== "") {
    const qty = normalizeDecimalString(input.qty);
    if (!isPositiveDecimal(qty)) {
      throw new Error("qty harus lebih besar dari 0.");
    }
    payload.qty = qty;
  }

  if (
    input?.unit_price !== undefined &&
    input?.unit_price !== null &&
    String(input.unit_price).trim() !== ""
  ) {
    const unitPrice = normalizeDecimalString(input.unit_price);
    if (unitPrice === null || unitPrice.startsWith("-")) {
      throw new Error("unit_price tidak boleh negatif.");
    }
    payload.unit_price = unitPrice;
  }

  return payload;
}

export function buildApproveStagingPayload(input = {}) {
  const payload = {};
  for (const key of ["ingredient_id", "tx_date", "category", "resolution_note"]) {
    const raw = input?.[key];
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
      payload[key] = String(raw).trim();
    }
  }
  for (const key of ["qty", "unit_price", "total_amount"]) {
    const raw = input?.[key];
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
      const dec = normalizeDecimalString(raw);
      if (dec === null) {
        throw new Error(`${key} harus berupa string desimal yang valid.`);
      }
      payload[key] = dec;
    }
  }
  return payload;
}

export function createStagingApi(client = apiClient) {
  return {
    listStaging: ({ status, document_id, limit } = {}, opts) =>
      client.get(`/api/staging${buildQuery({ status, document_id, limit })}`, opts),
    getStaging: (id, opts) =>
      client.get(`/api/staging/${encodeURIComponent(id)}`, opts),
    createManualStaging: (input, opts) =>
      client.post("/api/staging/manual", buildManualStagingPayload(input), opts),
    approveStaging: (id, override = {}, opts) =>
      client.post(
        `/api/staging/${encodeURIComponent(id)}/approve`,
        buildApproveStagingPayload(override),
        opts
      ),
    rejectStaging: (id, { reason } = {}, opts) =>
      client.post(
        `/api/staging/${encodeURIComponent(id)}/reject`,
        reason && String(reason).trim() ? { reason: String(reason).trim() } : {},
        opts
      ),
  };
}

export const stagingApi = createStagingApi();
