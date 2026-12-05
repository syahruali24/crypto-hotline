/**
 * Cloudflare Worker entry for Crypto Hotline.
 *
 * HTTP routes (mirror the Node server):
 *   GET  /health  — liveness probe
 *   GET  /        — tiny info page
 *   POST /twiml   — TwiML that connects an incoming call to Conversation Relay
 *   POST /call-ended — Connect action callback (empty TwiML)
 * WebSocket:
 *   /relay — forwarded to a fresh RelaySession Durable Object (one per call)
 *
 * Secrets are set with `wrangler secret put` (GROQ_API_KEY, TWILIO_AUTH_TOKEN).
 * PUBLIC_BASE_URL defaults to this Worker's own origin, so no env is needed
 * for the relay URL unless an override is wanted.
 */

import { WELCOME_GREETING } from "../../src/prompt.js";
import { getConfig, relayWebSocketUrl, type CfConfig, type Env } from "./env.js";
import { RelaySession } from "./relay-do.js";

const VERSION = "0.1.0";

export { RelaySession };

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
async function validateTwilioSignature(
  url: string,
  signature: string | undefined,
  authToken: string,
): Promise<boolean> {
  if (!signature || !authToken) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(authToken),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(url));
  const bytes = new Uint8Array(sig);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary) === signature;
}

/** TwiML for an incoming call: connect it to Conversation Relay. */
function buildTwiml(cfg: CfConfig): string {
  const relayUrl = relayWebSocketUrl(cfg.publicBaseUrl);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Response>\n` +
    `  <Connect action="/call-ended" method="POST">\n` +
    `    <ConversationRelay url="${escapeXml(relayUrl)}" ` +
    `language="id-ID" transcriptionLanguage="id-ID" ttsLanguage="id-ID" ` +
    `transcriptionProvider="google" speechModel="telephony" ` +
    `ttsProvider="google" voice="${escapeXml(cfg.twilioTtsVoice)}" ` +
    `welcomeGreeting="${escapeXml(WELCOME_GREETING)}" ` +
    `interruptible="true" dtmfDetection="true" />\n` +
    `  </Connect>\n` +
    `</Response>`
  );
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function xml(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/xml" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cfg = getConfig(env, request);
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json({
        ok: true,
        service: "crypto-hotline",
        version: VERSION,
        relay: "/relay",
        llmConfigured: Boolean(cfg.groqApiKey),
      });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return new Response(
        `<h1>Crypto Hotline</h1><p>Voice AI hotline (Bahasa Indonesia) for live crypto prices. ` +
          `Twilio Conversation Relay endpoint: <code>/relay</code>. ` +
          `TwiML endpoint: <code>POST /twiml</code>.</p>`,
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }

    if (request.method === "POST" && url.pathname === "/twiml") {
      return xml(buildTwiml(cfg));
    }

    if (request.method === "POST" && url.pathname === "/call-ended") {
      return xml(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);
    }

    if (url.pathname === "/relay") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return json({ ok: false, error: "websocket_upgrade_required" }, 400);
      }
      if (cfg.twilioValidateSignature) {
        const fullUrl = `${cfg.publicBaseUrl.replace(/^http/, "ws")}${url.pathname}${url.search}`;
        const signature = request.headers.get("x-twilio-signature") ?? undefined;
        const ok = await validateTwilioSignature(fullUrl, signature, cfg.twilioAuthToken);
        if (!ok) return new Response("Forbidden", { status: 403 });
      }
      // One Durable Object instance per call.
      const id = env.RELAY_SESSION.newUniqueId();
      const stub = env.RELAY_SESSION.get(id);
      return stub.fetch(request);
    }

    return json({ ok: false, error: "not_found" }, 404);
  },
};
