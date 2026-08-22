import { loadEnv, type Plugin, type ViteDevServer } from "vite";
import type { ServerResponse } from "node:http";
import { SIDEKICK_ANALYZE_PATH, handleSidekickAnalyze, sidekickResponseHeaders } from "./src/sidekick/analyze-handler";
import { handleSidekickChat } from "./src/sidekick/chat-handler";
import { handleSidekickConnection } from "./src/sidekick/connection-handler";
import { SIDEKICK_MAX_REQUEST_BODY_BYTES } from "./src/sidekick/config";
import type { SidekickEndpointResult } from "./src/sidekick/request-policy";

const endpoints = new Map([
  [SIDEKICK_ANALYZE_PATH, handleSidekickAnalyze],
  ["/api/sidekick/chat", handleSidekickChat],
  ["/api/sidekick/connection", handleSidekickConnection],
]);

function sendJson(response: ServerResponse, result: SidekickEndpointResult, sameOrigin?: string) {
  for (const [header, value] of Object.entries(sidekickResponseHeaders(sameOrigin))) response.setHeader(header, value);
  response.statusCode = result.status;
  response.end(result.body === undefined ? "" : JSON.stringify(result.body));
}

export function sidekickDevApi(): Plugin {
  let environmentKey: string | undefined;
  return {
    name: "sidekick-dev-api",
    apply: "serve",
    config(_config, { mode }) {
      environmentKey = loadEnv(mode, process.cwd(), "").VIETAPI_API_KEY ?? process.env.VIETAPI_API_KEY;
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (request, response, next) => {
        const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
        const handler = endpoints.get(pathname);
        if (!handler) {
          next();
          return;
        }

        const requestOrigin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;
        const forwardedProtocol = typeof request.headers["x-forwarded-proto"] === "string" ? request.headers["x-forwarded-proto"].split(",", 1)[0].trim() : "http";
        const serverOrigin = request.headers.host ? `${forwardedProtocol}://${request.headers.host}` : undefined;
        const sameOrigin = requestOrigin && serverOrigin && requestOrigin === serverOrigin ? requestOrigin : undefined;
        if (requestOrigin && !sameOrigin) {
          sendJson(response, { status: 403, body: { error: "CROSS_ORIGIN_REQUEST_DENIED" } });
          return;
        }

        const method = request.method ?? "GET";
        if (method !== "POST" && method !== "OPTIONS") {
          sendJson(response, await handler({ method, body: "" }), sameOrigin);
          return;
        }
        if (method === "OPTIONS") {
          sendJson(response, await handler({ method, body: "" }), sameOrigin);
          return;
        }
        const mediaType = typeof request.headers["content-type"] === "string"
          ? request.headers["content-type"].split(";", 1)[0].trim().toLowerCase()
          : undefined;
        if (!mediaType || !/^application\/(?:[a-z0-9!#$&^_.+-]+\+)?json$/u.test(mediaType)) {
          sendJson(response, { status: 415, body: { error: "UNSUPPORTED_MEDIA_TYPE" } }, sameOrigin);
          return;
        }
        const declaredLength = Number(request.headers["content-length"] ?? 0);
        if (Number.isFinite(declaredLength) && declaredLength > SIDEKICK_MAX_REQUEST_BODY_BYTES) {
          sendJson(response, { status: 413, body: { error: "PAYLOAD_TOO_LARGE" } }, sameOrigin);
          return;
        }

        const controller = new AbortController();
        const abort = () => controller.abort();
        request.once("aborted", abort);
        const chunks: Buffer[] = [];
        let receivedBytes = 0;
        try {
          for await (const chunk of request) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
            receivedBytes += buffer.byteLength;
            if (receivedBytes > SIDEKICK_MAX_REQUEST_BODY_BYTES) {
              sendJson(response, { status: 413, body: { error: "PAYLOAD_TOO_LARGE" } }, sameOrigin);
              return;
            }
            chunks.push(buffer);
          }
          const providerKeyHeader = typeof request.headers["x-sidekick-provider-key"] === "string"
            ? request.headers["x-sidekick-provider-key"]
            : undefined;
          const result = await handler({
            method,
            providerKeyHeader,
            environmentKey,
            clientIdentifier: request.socket.remoteAddress,
            body: Buffer.concat(chunks).toString("utf8"),
            signal: controller.signal,
          });
          if (!response.writableEnded) sendJson(response, result, sameOrigin);
        } catch {
          if (!response.writableEnded) sendJson(response, {
            status: controller.signal.aborted ? 499 : 400,
            body: { error: controller.signal.aborted ? "REQUEST_ABORTED" : "INVALID_REQUEST_BODY" },
          }, sameOrigin);
        } finally {
          request.off("aborted", abort);
        }
      });
    },
  };
}
