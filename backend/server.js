// Минимальный Node-сервер без зависимостей (Node 18.17+): POST /api/turn, OPTIONS, GET /healthz.
// Запуск: node server.js  (или npm start из папки backend/)

import http from "node:http";
import { pathToFileURL } from "node:url";
import { handleTurn, corsHeaders, errorResult, healthResult } from "./src/handler.js";
import { isStubMode } from "./src/llm.js";

const MAX_BODY_BYTES = 64 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on("data", (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) {
        const err = new Error("Request body too large");
        err.status = 413;
        reject(err);
        return;
      }
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

function send(res, result) {
  res.writeHead(result.status, result.headers);
  if (result.status === 204 || result.body === undefined) {
    res.end();
    return;
  }
  res.end(JSON.stringify(result.body));
}

export function createServer(env = process.env) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://localhost");

      if (req.method === "OPTIONS") {
        res.writeHead(204, corsHeaders(env));
        res.end();
        return;
      }

      if (url.pathname === "/healthz" && req.method === "GET") {
        send(res, healthResult(env));
        return;
      }

      if (url.pathname !== "/api/turn") {
        send(res, errorResult(404, "Not found. Use POST /api/turn", env));
        return;
      }

      if (req.method !== "POST") {
        send(res, errorResult(405, "Method not allowed. Use POST /api/turn", env, undefined, { Allow: "POST, OPTIONS" }));
        return;
      }

      let payload;
      try {
        const raw = await readBody(req);
        payload = JSON.parse(raw);
      } catch (err) {
        if (err?.status === 413) {
          send(res, errorResult(413, "Request body too large", env));
        } else {
          send(res, errorResult(400, "Invalid JSON body", env));
        }
        return;
      }

      // handleTurn всегда возвращает 200 для ошибок LLM (fallback), 400 — только для невалидного запроса.
      send(res, await handleTurn(payload, env));
    } catch (err) {
      console.error("[server] unhandled error:", err);
      if (!res.headersSent) {
        send(res, errorResult(500, "Internal server error", env));
      } else {
        res.end();
      }
    }
  });
}

const isMain = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;

if (isMain) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT) || 8787;
  const server = createServer(process.env);

  server.listen(port, host, () => {
    const mode = isStubMode(process.env) ? "stub" : "llm";
    console.log(`[lgame-ai-proxy] listening on http://${host}:${port} (mode: ${mode})`);
    console.log(`[lgame-ai-proxy] POST /api/turn | GET /healthz | CORS: ${process.env.CORS_ORIGIN || "*"}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
