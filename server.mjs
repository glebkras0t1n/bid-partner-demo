// Serves the demo page and gets it Nuance or Anam session tokens. The API keys stay here.
// Put the keys in .env next to this file. Run: node server.mjs
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { parseEnv } from "node:util";
import { anamPersona, SYSTEM_PROMPT, TOOLS, TOOL_INSTRUCTIONS } from "./agent.mjs";

const PORT = Number(process.env.PORT ?? 4317);
// Render sets RENDER. Off this computer the page needs a password, because every call costs money.
const HOSTED = Boolean(process.env.RENDER);
const HOST = HOSTED ? "0.0.0.0" : "127.0.0.1";
const PASSWORD = process.env.DEMO_PASSWORD;
if (HOSTED && !PASSWORD) throw new Error("Set DEMO_PASSWORD before hosting the demo.");

const digest = (text) => createHash("sha256").update(text).digest();
/** Browser sign-in prompt: any user name, the demo password. */
function allowed(request) {
  if (!PASSWORD) return true;
  const [scheme, value] = (request.headers.authorization ?? "").split(" ");
  if (scheme !== "Basic" || !value) return false;
  const given = Buffer.from(value, "base64").toString("utf8");
  return timingSafeEqual(digest(given.slice(given.indexOf(":") + 1)), digest(PASSWORD));
}

const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/page.js": ["page.js", "text/javascript; charset=utf-8"],
  "/data.js": ["data.js", "text/javascript; charset=utf-8"],
  "/docs.js": ["docs.js", "text/javascript; charset=utf-8"],
  "/sample-project-manual.pdf": ["sample-project-manual.pdf", "application/pdf"],
};

/** Read on each call, so a new key works without a restart. */
async function settings() {
  const file = await readFile(new URL(".env", import.meta.url), "utf8").catch(() => "");
  const set = Object.entries(parseEnv(file)).filter(([, value]) => value);
  return { ...process.env, ...Object.fromEntries(set) };
}

async function nuanceToken(env) {
  const response = await fetch("https://api.nuancelabs.ai/session-tokens", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.NUANCE_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personality: { persona_id: "mira", system_prompt: SYSTEM_PROMPT },
      interface_setup: {
        delegation: {
          type: "responses",
          responses: { model: "default", instructions: TOOL_INSTRUCTIONS, tools: TOOLS },
        },
        video: { input: { camera: false } },
      },
      end_user_id: "bid-partner-demo",
    }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Nuance answered ${response.status}: ${body}`);
  const { token, warnings } = JSON.parse(body);
  if (warnings?.length) console.warn("Nuance warnings:", warnings);
  return token;
}

async function anamToken(env) {
  const response = await fetch("https://api.anam.ai/v1/auth/session-token", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.ANAM_API_KEY}`, "Content-Type": "application/json" },
    // The SDK may retry a failed start up to 3 times with the same token.
    body: JSON.stringify({ personaConfig: anamPersona(env), maxSessions: 3, expiresInSeconds: 300 }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Anam answered ${response.status}: ${body}`);
  return JSON.parse(body).sessionToken;
}

const PARTNERS = {
  mira: { key: "NUANCE_API_KEY", token: nuanceToken },
  cara: { key: "ANAM_API_KEY", token: anamToken },
};

createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (path === "/healthz") {
    response.writeHead(200).end("ok");
    return;
  }
  if (!allowed(request)) {
    response.writeHead(401, { "WWW-Authenticate": 'Basic realm="Demo"' }).end("Password needed");
    return;
  }
  if (request.method === "GET" && path === "/api/partners") {
    const env = await settings();
    const ready = Object.entries(PARTNERS).map(([id, { key }]) => [id, Boolean(env[key])]);
    response
      .writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" })
      .end(JSON.stringify(Object.fromEntries(ready)));
    return;
  }
  const id = path.startsWith("/api/token/") ? path.slice("/api/token/".length) : "";
  const partner = Object.hasOwn(PARTNERS, id) && PARTNERS[id];
  if (request.method === "POST" && partner) {
    const env = await settings();
    if (!env[partner.key]) {
      response.writeHead(503).end(`No API key yet. Set ${partner.key} and call again.`);
      return;
    }
    try {
      const token = await partner.token(env);
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ token }));
    } catch (error) {
      console.error(error.message);
      response.writeHead(502).end("The call was refused. The reason is in the server's log.");
    }
    return;
  }
  const file = request.method === "GET" && FILES[path];
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  response
    .writeHead(200, { "Content-Type": file[1], "Cache-Control": "no-store" })
    .end(await readFile(new URL(file[0], import.meta.url)));
}).listen(PORT, HOST, () => console.log(`Open http://localhost:${PORT}`));
