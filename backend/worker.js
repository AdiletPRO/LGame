// Cloudflare Worker entrypoint: POST /api/turn (+ OPTIONS, GET /healthz).
// Запуск локально: npx wrangler dev (из папки backend/), деплой: npx wrangler deploy.

import { handleTurn, corsHeaders, errorResult, healthResult } from "./src/handler.js";

function toResponse(result) {
  return new Response(result.status === 204 ? null : JSON.stringify(result.body), {
    status: result.status,
    headers: result.headers,
  });
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    if (url.pathname === "/healthz" && request.method === "GET") {
      return toResponse(healthResult(env));
    }

    if (url.pathname !== "/api/turn") {
      return toResponse(errorResult(404, "Not found. Use POST /api/turn", env));
    }

    if (request.method !== "POST") {
      return toResponse(
        errorResult(405, "Method not allowed. Use POST /api/turn", env, undefined, { Allow: "POST, OPTIONS" }),
      );
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return toResponse(errorResult(400, "Invalid JSON body", env));
    }

    // handleTurn всегда возвращает 200 для ошибок LLM (fallback), 400 — только для невалидного запроса.
    return toResponse(await handleTurn(payload, env));
  },
};
