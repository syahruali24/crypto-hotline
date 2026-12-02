#!/usr/bin/env node
/**
 * Simulate a Twilio Conversation Relay call against a locally running server.
 *
 * Usage:
 *   npm run simulate -- "harga XRP berapa?"
 *   npm run simulate -- "500 XRP berapa rupiah?" "berapa harga bitcoin hari ini?"
 *
 * Connects to ws://localhost:3000/relay (or RELAY_URL), sends a `setup`
 * message, then one `prompt` message per argument with last:true, and prints
 * the `text` tokens the server sends back — exactly what Twilio would speak.
 * Exits non-zero if the server sends no text token for a prompt.
 */

const RELAY_URL = process.env.RELAY_URL ?? "ws://localhost:3000/relay";
const prompts = process.argv.slice(2);
if (prompts.length === 0) {
  prompts.push("harga XRP berapa?");
}

const { default: WebSocket } = await import("ws");

const ws = new WebSocket(RELAY_URL);
let failures = 0;

function waitForText(timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    let text = "";
    const timer = setTimeout(() => reject(new Error("timed out waiting for text token")), timeoutMs);
    const onMessage = (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "text") {
          text += msg.token ?? "";
          if (msg.last === true) {
            clearTimeout(timer);
            ws.off("message", onMessage);
            resolve(text);
          }
        } else if (msg.type === "error") {
          clearTimeout(timer);
          ws.off("message", onMessage);
          reject(new Error(`relay error: ${msg.description ?? "unknown"}`));
        }
      } catch {
        // ignore non-JSON frames
      }
    };
    ws.on("message", onMessage);
  });
}

ws.on("open", async () => {
  ws.send(
    JSON.stringify({
      type: "setup",
      sessionId: "VXSIMULATED0000000000000000000001",
      accountSid: "ACSIMULATED",
      callSid: "CASIMULATED",
      from: "+6281234567890",
      to: "+18005550101",
      callType: "PSTN",
      direction: "inbound",
      callStatus: "RINGING",
    }),
  );
  // Small delay so the server can log the setup first.
  await new Promise((r) => setTimeout(r, 200));

  for (const prompt of prompts) {
    console.log(`\nCALLER: ${prompt}`);
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: prompt, lang: "id-ID", last: true }));
    try {
      const reply = await waitForText();
      console.log(`AGENT: ${reply}`);
      if (!reply.trim()) {
        console.error("FAIL: empty reply");
        failures++;
      }
    } catch (err) {
      console.error(`FAIL: ${err.message}`);
      failures++;
    }
  }

  ws.close();
  process.exit(failures === 0 ? 0 : 1);
});

ws.on("error", (err) => {
  console.error(`WebSocket error: ${err.message}`);
  process.exit(1);
});
