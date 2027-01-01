// Modul API Audit Logs (append-only, read-only, /api/audit-logs).
import { apiClient } from "./client.js";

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

export function createAuditApi(client = apiClient) {
  return {
    listAuditLogs: ({ entity_id, entity_type, limit } = {}, opts) =>
      client.get(`/api/audit-logs${buildQuery({ entity_id, entity_type, limit })}`, opts),
  };
}

export const auditApi = createAuditApi();
