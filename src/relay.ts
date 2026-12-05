/**
 * Twilio Conversation Relay WebSocket session handler.
 *
 * Protocol (https://www.twilio.com/docs/voice/conversationrelay/websocket-messages):
 *   Incoming from Twilio:
 *     - setup:    first message; carries callSid, from, to, customParameters
 *     - prompt:   caller speech transcript; `last: true` when the turn is done
 *     - dtmf:     keypad press; { digit }
 *     - interrupt: caller spoke over our TTS; stop generating/speaking
 *     - info:     config-updated notifications (logged only)
 *     - error:    session error from Twilio (logged only)
 *   Outgoing to Twilio:
 *     - text: { token, last } — text converted to speech
 *     - end:  hang up the call
 *
 * We only answer on `prompt` messages with `last === true` (the caller
 * finished their turn). Partial prompts are ignored. An in-flight LLM
 * request is aborted on `interrupt` so we never keep talking over the caller.
 */

import type { WebSocket } from "ws";
import { agentReply, type ChatMessage } from "./llm.js";
import { config } from "./config.js";

interface SetupMessage {
  type: "setup";
  callSid?: string;
  streamSid?: string;
  from?: string;
  to?: string;
  customParameters?: Record<string, string>;
}

interface PromptMessage {
  type: "prompt";
  voicePrompt?: string;
  lang?: string;
  last?: boolean;
}

interface DtmfMessage {
  type: "dtmf";
  digit?: string;
}

type RelayMessage = SetupMessage | PromptMessage | DtmfMessage | { type: string };

function sendText(ws: WebSocket, token: string, last: boolean): void {
  ws.send(JSON.stringify({ type: "text", token, last, interruptible: true }));
}

export function handleRelayConnection(ws: WebSocket): void {
  let callSid = "unknown";
  let from = "unknown";
  const history: ChatMessage[] = [];
  let inFlight: AbortController | null = null;
  let lastSpoken = "";

  ws.on("message", async (raw: Buffer) => {
    let msg: RelayMessage;
    try {
      msg = JSON.parse(raw.toString()) as RelayMessage;
    } catch {
      console.error(`[${callSid}] received non-JSON message, ignoring`);
      return;
    }

    switch (msg.type) {
      case "setup": {
        const setup = msg as SetupMessage;
        callSid = setup.callSid ?? "unknown";
        from = setup.from ?? "unknown";
        console.log(`[${callSid}] setup: from=${from} to=${setup.to ?? "?"}`);
        break;
      }

      case "prompt": {
        const prompt = msg as PromptMessage;
        // Only act when the caller finished speaking.
        if (prompt.last !== true) break;
        const text = (prompt.voicePrompt ?? "").trim();
        if (!text) break;
        console.log(`[${callSid}] caller: ${text}`);

        // Abort any previous turn still generating (e.g. double prompt).
        inFlight?.abort();
        const controller = new AbortController();
        inFlight = controller;
        try {
          const reply = await agentReply(history, text, config, controller.signal);
          if (controller.signal.aborted) return; // caller interrupted us
          lastSpoken = reply.text;
          console.log(
            `[${callSid}] agent: ${reply.text} (tools: ${reply.toolCalls
              .map((t) => t.name)
              .join(",") || "none"})`,
          );
          sendText(ws, reply.text, true);
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
          console.error(`[${callSid}] agent turn failed:`, err);
          sendText(ws, "Maaf, ada gangguan sebentar. Coba tanya lagi ya.", true);
        } finally {
          if (inFlight === controller) inFlight = null;
        }
        break;
      }

      case "interrupt": {
        console.log(`[${callSid}] caller interrupted TTS`);
        inFlight?.abort();
        break;
      }

      case "dtmf": {
        const digit = (msg as DtmfMessage).digit ?? "?";
        console.log(`[${callSid}] dtmf: ${digit}`);
        // Press 1 to hear the last answer again.
        if (digit === "1" && lastSpoken) {
          sendText(ws, lastSpoken, true);
        }
        break;
      }

      case "info":
      case "error":
        console.log(`[${callSid}] ${msg.type}: ${raw.toString().slice(0, 300)}`);
        break;

      default:
        console.log(`[${callSid}] unknown message type: ${msg.type}`);
    }
  });

  ws.on("close", () => {
    inFlight?.abort();
    console.log(`[${callSid}] connection closed`);
  });

  ws.on("error", (err) => {
    console.error(`[${callSid}] websocket error:`, err.message);
  });
}
