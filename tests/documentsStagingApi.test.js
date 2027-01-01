import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient, ApiError } from "../src/api/client.js";
import { createDocumentsApi, MAX_UPLOAD_BYTES } from "../src/api/documentsApi.js";
import {
  buildManualStagingPayload,
  createStagingApi,
} from "../src/api/stagingApi.js";

test("documentsApi sends FormData without forcing application/json and handles 202 and 429 Retry-After", async () => {
  const calls = [];
  const client = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-token",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (calls.length === 1) {
        return new Response(
          JSON.stringify({ document_id: "doc-1", pipeline_status: "UPLOADED" }),
          { status: 202, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          error_code: "LLM_RATE_LIMIT_EXCEEDED",
          message: "Kuota habis sementara.",
          request_id: "req_429",
        }),
        { status: 429, headers: { "content-type": "application/json", "retry-after": "25" } }
      );
    },
  });

  const api = createDocumentsApi(client);
  const fakeFile = new Blob(["tx_date,category,total_amount\n"], { type: "text/csv" });
  const res = await api.uploadDocument({ sourceType: "csv_mutation", file: fakeFile });
  assert.equal(res.document_id, "doc-1");
  assert.ok(calls[0].init.body instanceof FormData);
  assert.equal(calls[0].init.headers["Content-Type"], undefined);
  assert.equal(calls[0].init.headers.Authorization, "Bearer jwt-token");
  assert.equal(calls[0].init.body.get("source_type"), "csv_mutation");

  await assert.rejects(
    () => api.uploadDocument({ sourceType: "receipt_photo", file: new Blob(["img"]) }),
    (err) => err instanceof ApiError && err.status === 429 && err.retryAfterSecs === 25
  );

  // Oversized file rejected before hitting fetch
  assert.throws(() =>
    api.uploadDocument({ sourceType: "receipt_photo", file: { size: MAX_UPLOAD_BYTES + 1 } })
  );
  assert.throws(() => api.uploadDocument({ sourceType: "manual_entry", file: fakeFile }));
});

test("stagingApi validates manual positive string payload and handles approve/reject/409", async () => {
  const calls = [];
  const client = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-token",
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (url.endsWith("/approve")) {
        return new Response(
          JSON.stringify({
            error_code: "REVIEW_ALREADY_APPROVED",
            message: "Sudah disahkan sebelumnya.",
            request_id: "req_409",
          }),
          { status: 409, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ id: "stg-1", review_status: "PENDING_REVIEW" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const api = createStagingApi(client);
  await api.createManualStaging({
    tx_date: "2027-01-02",
    direction: "income",
    amount: "150000.00",
    category: "QRIS",
    description: "Penjualan shift pagi",
    payment_method: "QRIS",
  });

  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, "http://localhost:8080/api/staging/manual");
  assert.equal(calls[0].body.direction, "INCOME");
  assert.equal(calls[0].body.amount, "150000.00");
  assert.equal(typeof calls[0].body.amount, "string");

  await assert.rejects(
    () => api.approveStaging("stg-1", { category: "QRIS", total_amount: "150000.00" }),
    (err) => err instanceof ApiError && err.status === 409 && err.errorCode === "REVIEW_ALREADY_APPROVED"
  );

  await api.rejectStaging("stg-2", { reason: "Duplikat" });
  assert.equal(calls[2].url, "http://localhost:8080/api/staging/stg-2/reject");
  assert.deepEqual(calls[2].body, { reason: "Duplikat" });

  // Reject negative/zero amounts and invalid direction
  assert.throws(() =>
    buildManualStagingPayload({
      tx_date: "2027-01-02",
      direction: "EXPENSE",
      amount: "-10000",
      category: "Bahan baku",
    })
  );
  assert.throws(() =>
    buildManualStagingPayload({
      tx_date: "2027-01-02",
      direction: "INCOME",
      amount: "0",
      category: "Penjualan",
    })
  );
});
