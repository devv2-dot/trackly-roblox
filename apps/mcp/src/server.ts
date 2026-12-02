import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { allow, authenticate } from "./db.js";
import { registerTools } from "./tools.js";

const PORT = Number(process.env.PORT ?? 8787);
const MAX_BODY = 256 * 1024;

function json(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new Error("BODY_TOO_LARGE");
    chunks.push(c as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
}

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/health") return json(res, 200, { ok: true });

  // /mcp (token en en-tête Authorization) ou /mcp/<token> (connecteurs sans en-tête personnalisé)
  const m = url.pathname.match(/^\/mcp(?:\/(trk_[A-Za-z0-9_-]+))?\/?$/);
  if (!m) return json(res, 404, { error: "not_found" });
  const bearer = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
  const ctx = await authenticate(bearer ?? m[1] ?? null).catch(() => null);
  if (!ctx) return json(res, 401, { error: "invalid_token", message: "Token Trackly invalide, expiré, révoqué, ou offre sans accès MCP (Max/Studio requis)." }, { "WWW-Authenticate": 'Bearer realm="trackly"' });
  if (!(await allow(ctx).catch(() => false))) return json(res, 429, { error: "rate_limited", message: "Limite atteinte (60/min, 2000/jour)." }, { "Retry-After": "60" });

  try {
    const body = req.method === "POST" ? await readBody(req) : undefined;
    // Mode sans état : un serveur MCP par requête, aucune donnée partagée entre utilisateurs.
    const mcp = new McpServer({ name: "trackly", version: "1.0.0" }, {
      instructions: "Données de marché Roblox/Steam collectées par Trackly. Réponds uniquement à partir des données renvoyées ; si une valeur est null, dis qu'elle est indisponible. Les croissances sont des ratios (0.25 = +25 %).",
    });
    registerTools(mcp);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transport.close().catch(() => {}); mcp.close().catch(() => {}); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "error";
    console.error("[mcp]", ctx.userId, msg);
    if (!res.headersSent) json(res, msg === "BODY_TOO_LARGE" ? 413 : 400, { error: msg === "BODY_TOO_LARGE" ? "body_too_large" : "bad_request" });
  }
});

server.listen(PORT, () => console.log(`Trackly MCP prêt sur http://localhost:${PORT}/mcp`));
