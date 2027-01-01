import test from "node:test";
import assert from "node:assert/strict";
import {
  formatRupiahString,
  formatPercentString,
  normalizeDecimalString,
  parseRupiahInput,
  compareDecimalToZero,
} from "../src/api/money.js";
import { createApiClient, parseRetryAfterHeader, ApiError } from "../src/api/client.js";
import { createSseParser, subscribeEvents } from "../src/api/sse.js";

test("money string helpers format and parse without JS float math", () => {
  assert.equal(formatRupiahString("1500000.00"), "Rp1.500.000");
  assert.equal(formatRupiahString("-250000.50"), "−Rp250.000,5");
  assert.equal(formatRupiahString("99999999999999.99"), "Rp99.999.999.999.999,99");
  assert.equal(formatRupiahString("0.00"), "Rp0");
  assert.equal(formatRupiahString("-0.00"), "Rp0");
  assert.equal(formatRupiahString(null), "—");

  assert.equal(formatPercentString("35.00"), "35%");
  assert.equal(formatPercentString("42.50"), "42,5%");
  assert.equal(formatPercentString("-5.25"), "−5,25%");

  assert.equal(parseRupiahInput("Rp 1.500.000"), "1500000");
  assert.equal(parseRupiahInput("1.500.000,75"), "1500000.75");
  assert.equal(parseRupiahInput("25000.50"), "25000.50");
  assert.equal(parseRupiahInput("abc"), null);
  assert.equal(normalizeDecimalString("0012.30"), "12.30");

  assert.equal(compareDecimalToZero("0.00"), 0);
  assert.equal(compareDecimalToZero("-0.01"), -1);
  assert.equal(compareDecimalToZero("12.00"), 1);
});

test("apiClient injects Bearer header and handles 401, 409, and 429 Retry-After", async () => {
  const calls = [];
  let unauthorizedCount = 0;

  const client401 = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-test-token",
    onUnauthorized: () => {
      unauthorizedCount += 1;
    },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({
          error_code: "TOKEN_EXPIRED",
          message: "Token kadaluwarsa.",
          request_id: "req_1",
        }),
        { status: 401, headers: { "content-type": "application/json" } }
      );
    },
  });

  await assert.rejects(
    () => client401.get("/api/auth/me"),
    (err) => err instanceof ApiError && err.status === 401 && err.errorCode === "TOKEN_EXPIRED"
  );
  assert.equal(calls[0].url, "http://localhost:8080/api/auth/me");
  assert.equal(calls[0].init.headers.Authorization, "Bearer jwt-test-token");
  assert.equal(unauthorizedCount, 1);

  const client429 = createApiClient({
    baseUrl: "http://localhost:8080/",
    getToken: async () => "jwt-test-token",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error_code: "LLM_RATE_LIMIT_EXCEEDED",
          message: "Terlalu banyak permintaan AI.",
          request_id: "req_2",
        }),
        {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "30" },
        }
      ),
  });

  await assert.rejects(
    () => client429.post("/api/copilot/chat", { message: "Halo" }),
    (err) =>
      err instanceof ApiError &&
      err.status === 429 &&
      err.errorCode === "LLM_RATE_LIMIT_EXCEEDED" &&
      err.retryAfterSecs === 30
  );

  const client409 = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-test-token",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error_code: "REVIEW_ALREADY_APPROVED",
          message: "Transaksi sudah disetujui sebelumnya.",
          request_id: "req_3",
        }),
        { status: 409, headers: { "content-type": "application/json" } }
      ),
  });

  await assert.rejects(
    () => client409.post("/api/staging/abc/approve", {}),
    (err) => err.status === 409 && err.errorCode === "REVIEW_ALREADY_APPROVED"
  );

  assert.equal(parseRetryAfterHeader("45"), 45);
  assert.equal(parseRetryAfterHeader("invalid"), null);
});

test("SSE parser and subscribeEvents use Authorization Bearer header, never query string", async () => {
  const received = [];
  const parser = createSseParser((ev) => received.push(ev));
  parser.push(": keep-alive\n\n");
  parser.push('event: document_status\ndata: {"pipeline_status":"PENDING_REVIEW"}\n\n');
  parser.end();

  assert.equal(received.length, 1);
  assert.equal(received[0].event, "document_status");
  assert.equal(received[0].data.pipeline_status, "PENDING_REVIEW");

  let capturedUrl = "";
  let capturedAuth = "";
  const events = [];

  await new Promise((resolve) => {
    const close = subscribeEvents({
      baseUrl: "http://localhost:8080",
      getToken: async () => "secret-jwt-value",
      fetchImpl: async (url, init) => {
        capturedUrl = url;
        capturedAuth = init.headers.Authorization;
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode('event: margin_alert_narrative_ready\ndata: {"alert_id":"a1"}\n\n')
            );
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      },
      onEvent: (ev) => {
        events.push(ev);
        close();
        resolve();
      },
      initialRetryMs: 60000,
    });
  });

  assert.equal(capturedUrl, "http://localhost:8080/api/events/stream");
  assert.equal(capturedUrl.includes("token"), false);
  assert.equal(capturedUrl.includes("secret-jwt-value"), false);
  assert.equal(capturedAuth, "Bearer secret-jwt-value");
  assert.equal(events[0].event, "margin_alert_narrative_ready");
  assert.equal(events[0].data.alert_id, "a1");
});
