// Modul API Dashboard, Laporan Laba Rugi (basis kas), dan Buku Besar read-only.
import { apiClient } from "./client.js";

function buildQueryString(params) {
  const sp = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      sp.set(k, String(v).trim());
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export function createLedgerApi(client = apiClient) {
  return {
    getDashboardSummary: (opts) => client.get("/api/dashboard/summary", opts),
    getPnlReport: ({ from, to } = {}, opts) => {
      if (!from || !to) {
        throw new Error("Parameter tanggal 'from' dan 'to' (YYYY-MM-DD) wajib diisi.");
      }
      return client.get(`/api/reports/pnl${buildQueryString({ from, to })}`, opts);
    },
    listLedger: ({ from, to, category, limit } = {}, opts) =>
      client.get(`/api/ledger${buildQueryString({ from, to, category, limit })}`, opts),
  };
}

export const ledgerApi = createLedgerApi();
