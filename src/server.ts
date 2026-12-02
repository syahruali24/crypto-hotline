/**
 * Crypto Hotline server.
 *
 * HTTP routes:
 *   GET  /health  — liveness probe (also the keep-alive target on free hosts)
 *   GET  /        — tiny info page
 *   POST /twiml   — TwiML that connects an incoming call to Conversation Relay
 * WebSocket:
 *   /relay        — Twilio Conversation Relay endpoint (see relay.ts)
 *
 * Run:  npm run build && npm start   (or: npm run dev)
 * Env:  see .env.example — GROQ_API_KEY is required for live answers.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHmac } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { config, relayWebSocketUrl } from "./config.js";
import { WELCOME_GREETING } from "./prompt.js";
import { handleRelayConnection } from "./relay.js";

const VERSION = "0.1.0";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Validate Twilio's X-Twilio-Signature on the WebSocket upgrade request.
 * Algorithm: HMAC-SHA1(authToken, full URL) base64-encoded. Only enforced
 * when TWILIO_VALIDATE_SIGNATURE=true and a signature header is present.
 */
export function validateTwilioSignature(url: string, signature: string | undefined): boolean {
  if (!config.twilioValidateSignature) return true;
  if (!signature || !config.twilioAuthToken) return false;
  const expected = createHmac("sha1", config.twilioAuthToken).update(url).digest("base64");
  return expected === signature;
}

/** TwiML for an incoming call: connect it to Conversation Relay. */
export function buildTwiml(): string {
  const relayUrl = relayWebSocketUrl();
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Response>\n` +
    `  <Connect action="/call-ended" method="POST">\n` +
    `    <ConversationRelay url="${escapeXml(relayUrl)}" ` +
    `language="id-ID" transcriptionLanguage="id-ID" ttsLanguage="id-ID" ` +
    `transcriptionProvider="google" speechModel="telephony" ` +
    `ttsProvider="google" voice="${escapeXml(config.twilioTtsVoice)}" ` +
    `welcomeGreeting="${escapeXml(WELCOME_GREETING)}" ` +
    `interruptible="true" dtmfDetection="true" />\n` +
    `  </Connect>\n` +
    `</Response>`
  );
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (req.method === "GET" && url.pathname === "/health") {
    sendJson(res, 200, {
      ok: true,
      service: "crypto-hotline",
      version: VERSION,
      relay: "/relay",
      llmConfigured: Boolean(config.groqApiKey),
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      `<h1>Crypto Hotline</h1><p>Voice AI hotline (Bahasa Indonesia) for live crypto prices. ` +
        `Twilio Conversation Relay endpoint: <code>/relay</code>. ` +
        `TwiML endpoint: <code>POST /twiml</code>.</p>`,
    );
    return;
  }

  if (req.method === "POST" && url.pathname === "/twiml") {
    res.writeHead(200, { "Content-Type": "text/xml" });
    res.end(buildTwiml());
    return;
  }

  if (req.method === "POST" && url.pathname === "/call-ended") {
    console.log("call ended (Connect action callback)");
    res.writeHead(200, { "Content-Type": "text/xml" });
    res.end(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);
    return;
  }

  sendJson(res, 404, { ok: false, error: "not_found" });
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req: IncomingMessage, socket, head: Buffer) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  if (url.pathname !== "/relay") {
    socket.destroy();
    return;
  }
  const fullUrl = `${config.publicBaseUrl.replace(/^http/, "ws")}${req.url ?? "/relay"}`;
  const signature = req.headers["x-twilio-signature"] as string | undefined;
  if (!validateTwilioSignature(fullUrl, signature)) {
    console.error("rejected WS upgrade: bad Twilio signature");
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws: WebSocket) => {
  handleRelayConnection(ws);
});

server.listen(config.port, () => {
  console.log(`crypto-hotline v${VERSION} listening on :${config.port}`);
  console.log(`  health:  http://localhost:${config.port}/health`);
  console.log(`  twiml:   POST http://localhost:${config.port}/twiml`);
  console.log(`  relay:   ${relayWebSocketUrl()}`);
  if (!config.groqApiKey) {
    console.log("  WARNING: GROQ_API_KEY is not set — agent answers will fall back.");
  }
});
