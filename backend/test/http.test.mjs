import test from "node:test";
import assert from "node:assert/strict";

import { createServer } from "../server.js";
import worker from "../worker.js";

const STUB_ENV = { LLM_PROVIDER: "stub" };

function validRequest(overrides = {}) {
  return {
    player_text: "Good evening, Master Thomas. Could you please tell me about the night the key disappeared?",
    language: "English",
    level: "A2",
    trust: 50,
    suspicion: 20,
    clue_flags: [],
    weak_spots: [],
    recent_history: [],
    ...overrides,
  };
}

async function withServer(fn) {
  const server = createServer(STUB_ENV);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("Node server: POST /api/turn returns contract response with CORS headers", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validRequest()),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(res.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(res.headers.get("x-turn-source"), "stub");
    const body = await res.json();
    assert.equal(body.emotion, "cooperative");
    assert.equal(body.off_topic, false);
    assert.deepEqual(body.clue_flags, []);
    assert.equal(typeof body.npc_text, "string");
  });
});

test("Node server: OPTIONS preflight, healthz, 404, 405 and bad JSON", async () => {
  await withServer(async (baseUrl) => {
    const preflight = await fetch(`${baseUrl}/api/turn`, {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:8080", "Access-Control-Request-Method": "POST" },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
    assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);
    assert.match(preflight.headers.get("access-control-allow-headers"), /Content-Type/i);

    const health = await fetch(`${baseUrl}/healthz`);
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.mode, "stub");

    const notFound = await fetch(`${baseUrl}/nope`);
    assert.equal(notFound.status, 404);
    assert.equal(notFound.headers.get("access-control-allow-origin"), "*");

    const wrongMethod = await fetch(`${baseUrl}/api/turn`);
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get("allow"), "POST, OPTIONS");

    const badJson = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{broken",
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).error, "Invalid JSON body");

    const invalid = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validRequest({ player_text: "x".repeat(161) })),
    });
    assert.equal(invalid.status, 400);
    const invalidBody = await invalid.json();
    assert.equal(invalidBody.field, "player_text");
    assert.equal(invalid.headers.get("access-control-allow-origin"), "*");
  });
});

test("Node server: CORS_ORIGIN override", async () => {
  const server = createServer({ LLM_PROVIDER: "stub", CORS_ORIGIN: "https://lgame.example" });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/turn`, {
      method: "OPTIONS",
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "https://lgame.example");
    assert.equal(res.headers.get("vary"), "Origin");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Cloudflare Worker: fetch handler supports turn, preflight, healthz and errors", async () => {
  const turnReq = new Request("https://example.workers.dev/api/turn", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost" },
    body: JSON.stringify(validRequest({ player_text: "I seen a lantern near your forge last night." })),
  });
  const turnRes = await worker.fetch(turnReq, STUB_ENV);
  assert.equal(turnRes.status, 200);
  assert.equal(turnRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(turnRes.headers.get("x-turn-source"), "stub");
  const turnBody = await turnRes.json();
  assert.deepEqual(turnBody.clue_flags, ["saw_lantern"]);
  assert.ok(turnBody.weak_spots.includes("past_tense"));
  assert.match(turnBody.grammar_note, /saw|Past Simple/i);

  const preflight = await worker.fetch(new Request("https://example.workers.dev/api/turn", { method: "OPTIONS" }), STUB_ENV);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");

  const health = await worker.fetch(new Request("https://example.workers.dev/healthz"), STUB_ENV);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).mode, "stub");

  const notFound = await worker.fetch(new Request("https://example.workers.dev/api/other", { method: "POST" }), STUB_ENV);
  assert.equal(notFound.status, 404);

  const wrongMethod = await worker.fetch(new Request("https://example.workers.dev/api/turn", { method: "GET" }), STUB_ENV);
  assert.equal(wrongMethod.status, 405);

  const badJson = await worker.fetch(
    new Request("https://example.workers.dev/api/turn", { method: "POST", body: "{oops" }),
    STUB_ENV,
  );
  assert.equal(badJson.status, 400);

  const badField = await worker.fetch(
    new Request("https://example.workers.dev/api/turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validRequest({ language: "Klingon" })),
    }),
    STUB_ENV,
  );
  assert.equal(badField.status, 400);
  assert.equal((await badField.json()).field, "language");
});

test("Cloudflare Worker: LLM failure inside Worker still returns HTTP 200 fallback", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("upstream down", { status: 503 });
  try {
    const res = await worker.fetch(
      new Request("https://example.workers.dev/api/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validRequest({ suspicion: 90 })),
      }),
      { LLM_API_KEY: "test-key", LLM_TIMEOUT_MS: "1000" },
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-turn-source"), "fallback");
    const body = await res.json();
    assert.equal(body.ending, "lose");
    assert.equal(body.trust_delta, 0);
    assert.equal(body.suspicion_delta, 0);
    assert.deepEqual(body.clue_flags, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
