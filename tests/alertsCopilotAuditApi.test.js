import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient, ApiError } from "../src/api/client.js";
import {
  buildApproveProposalPayload,
  buildManualWaUrl,
  createAlertsApi,
} from "../src/api/alertsApi.js";
import {
  buildChatMessagePayload,
  createCopilotApi,
  MAX_COPILOT_MESSAGE_LENGTH,
} from "../src/api/copilotApi.js";
import { createAuditApi } from "../src/api/auditApi.js";

test("alertsApi supports list/detail/dismiss/approve/reject and enforces string decimals & 409/429", async () => {
  const calls = [];
  const client = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-token",
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (url.endsWith("/dismiss")) {
        return new Response(
          JSON.stringify({
            error_code: "ALERT_ALREADY_CLOSED",
            message: "Alert sudah ditutup.",
            request_id: "req_409",
          }),
          { status: 409, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const api = createAlertsApi(client);
  await api.listAlerts({ status: "OPEN", limit: 20 });
  await api.getAlert("alert-1");
  await api.approveProposal("alert-1", "prop-1", {
    supplier_discount_pct: "12.5",
    override_payload: { discount_pct: "12.5" },
    resolution_note: "Nego tahap 1",
  });
  await api.rejectProposal("alert-1", "prop-2");

  assert.equal(calls[0].url, "http://localhost:8080/api/alerts?status=OPEN&limit=20");
  assert.equal(calls[1].url, "http://localhost:8080/api/alerts/alert-1");
  assert.equal(calls[2].url, "http://localhost:8080/api/alerts/alert-1/proposals/prop-1/approve");
  assert.deepEqual(calls[2].body, {
    override_payload: { discount_pct: "12.5" },
    supplier_discount_pct: "12.5",
    resolution_note: "Nego tahap 1",
  });
  assert.equal(calls[3].url, "http://localhost:8080/api/alerts/alert-1/proposals/prop-2/reject");

  await assert.rejects(
    () => api.dismissAlert("alert-1"),
    (err) => err instanceof ApiError && err.status === 409 && err.errorCode === "ALERT_ALREADY_CLOSED"
  );

  // Validasi anti float & rentang diskon [0, 100)
  assert.throws(() => buildApproveProposalPayload({ override_payload: { discount_pct: 12.5 } }));
  assert.throws(() => buildApproveProposalPayload({ supplier_discount_pct: "100" }));
  assert.throws(() => buildApproveProposalPayload({ supplier_discount_pct: "-1" }));
  assert.deepEqual(buildApproveProposalPayload({ supplier_discount_pct: "99.99" }), {
    supplier_discount_pct: "99.99",
  });

  // URL wa.me manual
  assert.equal(
    buildManualWaUrl("Halo supplier", "0812-3456-7890"),
    "https://wa.me/6281234567890?text=Halo%20supplier"
  );
  assert.equal(buildManualWaUrl("Halo", ""), "https://wa.me/?text=Halo");
});

test("copilotApi fetches history, posts message, validates length, and handles 429 Retry-After", async () => {
  const calls = [];
  const client = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-token",
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (init.method === "POST") {
        return new Response(
          JSON.stringify({
            error_code: "LLM_RATE_LIMIT_EXCEEDED",
            message: "Terlalu banyak permintaan AI.",
            request_id: "req_429",
          }),
          { status: 429, headers: { "content-type": "application/json", "retry-after": "18" } }
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const api = createCopilotApi(client);
  await api.listMessages({ limit: 100 });
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].url, "http://localhost:8080/api/copilot/chat?limit=100");

  await assert.rejects(
    () => api.sendMessage("Ringkas kas saya"),
    (err) => err instanceof ApiError && err.status === 429 && err.retryAfterSecs === 18
  );
  assert.equal(calls[1].method, "POST");
  assert.deepEqual(calls[1].body, { message: "Ringkas kas saya" });

  assert.throws(() => buildChatMessagePayload("   "));
  assert.throws(() => buildChatMessagePayload("a".repeat(MAX_COPILOT_MESSAGE_LENGTH + 1)));
});

test("auditApi passes entity_type, entity_id, and limit query params", async () => {
  const urls = [];
  const client = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-token",
    fetchImpl: async (url) => {
      urls.push(url);
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const api = createAuditApi(client);
  await api.listAuditLogs({
    entity_type: "margin_alert",
    entity_id: "11111111-1111-1111-1111-111111111111",
    limit: 25,
  });
  await api.listAuditLogs({});

  assert.equal(
    urls[0],
    "http://localhost:8080/api/audit-logs?entity_id=11111111-1111-1111-1111-111111111111&entity_type=margin_alert&limit=25"
  );
  assert.equal(urls[1], "http://localhost:8080/api/audit-logs");
});
