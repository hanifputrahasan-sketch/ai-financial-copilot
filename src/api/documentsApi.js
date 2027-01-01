// Modul API dokumen intake (/api/documents, upload multipart AI/CSV, retry).
import { apiClient } from "./client.js";

export const ALLOWED_SOURCE_TYPES = Object.freeze([
  "receipt_photo",
  "chat_screenshot",
  "csv_mutation",
]);

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB sesuai MAX_UPLOAD_MB backend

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

export function buildUploadFormData({ sourceType, file }) {
  if (!ALLOWED_SOURCE_TYPES.includes(sourceType)) {
    throw new Error(`source_type '${sourceType}' tidak valid.`);
  }
  if (!file) {
    throw new Error("File wajib dipilih.");
  }
  if (typeof file.size === "number" && file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Ukuran file melebihi batas maksimum 5 MB.");
  }
  const fd = new FormData();
  fd.append("source_type", sourceType);
  fd.append("file", file);
  return fd;
}

export function createDocumentsApi(client = apiClient) {
  return {
    listDocuments: ({ limit } = {}, opts) =>
      client.get(`/api/documents${buildQuery({ limit })}`, opts),
    getDocument: (id, opts) =>
      client.get(`/api/documents/${encodeURIComponent(id)}`, opts),
    // `body` berupa FormData -> `client.js` otomatis tidak memaksa Content-Type: application/json.
    uploadDocument: ({ sourceType, file }, opts) =>
      client.post("/api/documents/upload", buildUploadFormData({ sourceType, file }), opts),
    retryDocument: (id, opts) =>
      client.post(`/api/documents/${encodeURIComponent(id)}/retry`, undefined, opts),
  };
}

export const documentsApi = createDocumentsApi();
