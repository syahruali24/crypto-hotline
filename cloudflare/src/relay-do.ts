/**
 * Durable Object holding one Twilio Conversation Relay call.
 *
 * Ported from src/relay.ts (Node `ws` version). One DO instance = one call:
 * the Worker creates a fresh unique id per WebSocket upgrade, so the
 * instance fields below (history, callSid, in-flight abort) are per-call
 * by construction. Hibernation keeps the socket and in-memory state alive
 * between turns; the object wakes on each incoming message.
 *
 * Protocol (https://www.twilio.com/docs/voice/conversationrelay/websocket-messages):
 *   Incoming from Twilio: setup, prompt (act only when last === true),
 *   dtmf, interrupt, info, error.
 *   Outgoing to Twilio: text { token, last }, end.
 */

import { DurableObject } from "cloudflare:workers";
import { agentReply, type ChatMessage } from "../../src/llm.js";
import { getConfig, type Env } from "./env.js";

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

export class RelaySession extends DurableObject<Env> {
  private callSid = "unknown";
  private from = "unknown";
  private history: ChatMessage[] = [];
  private inFlight: AbortController | null = null;
  private lastSpoken = "";
  private ws: WebSocket | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  async fetch(request: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    this.ws = server;
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    let msg: RelayMessage;
    try {
      msg = JSON.parse(raw) as RelayMessage;
    } catch {
      console.error(`[${this.callSid}] received non-JSON message, ignoring`);
      return;
    }

    switch (msg.type) {
      case "setup": {
        const setup = msg as SetupMessage;
        this.callSid = setup.callSid ?? "unknown";
        this.from = setup.from ?? "unknown";
        console.log(`[${this.callSid}] setup: from=${this.from} to=${setup.to ?? "?"}`);
        break;
      }

      case "prompt": {
        const prompt = msg as PromptMessage;
        // Only act when the caller finished speaking.
        if (prompt.last !== true) break;
        const text = (prompt.voicePrompt ?? "").trim();
        if (!text) break;
        console.log(`[${this.callSid}] caller: ${text}`);

        // Abort any previous turn still generating (e.g. double prompt).
        this.inFlight?.abort();
        const controller = new AbortController();
        this.inFlight = controller;
        try {
          const reply = await agentReply(this.history, text, getConfig(this.env), controller.signal);
          if (controller.signal.aborted) return; // caller interrupted us
          this.lastSpoken = reply.text;
          console.log(
            `[${this.callSid}] agent: ${reply.text} (tools: ${reply.toolCalls
              .map((t) => t.name)
              .join(",") || "none"})`,
          );
          this.sendText(reply.text, true);
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
          console.error(`[${this.callSid}] agent turn failed:`, err);
          this.sendText("Maaf, ada gangguan sebentar. Coba tanya lagi ya.", true);
        } finally {
          if (this.inFlight === controller) this.inFlight = null;
        }
        break;
      }

      case "interrupt": {
        console.log(`[${this.callSid}] caller interrupted TTS`);
        this.inFlight?.abort();
        break;
      }

      case "dtmf": {
        const digit = (msg as DtmfMessage).digit ?? "?";
        console.log(`[${this.callSid}] dtmf: ${digit}`);
        // Press 1 to hear the last answer again.
        if (digit === "1" && this.lastSpoken) {
          this.sendText(this.lastSpoken, true);
        }
        break;
      }

      case "info":
      case "error":
        console.log(`[${this.callSid}] ${msg.type}: ${raw.slice(0, 300)}`);
        break;

      default:
        console.log(`[${this.callSid}] unknown message type: ${msg.type}`);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean): Promise<void> {
    this.inFlight?.abort();
    console.log(`[${this.callSid}] connection closed (${code} ${reason || ""})`);
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error(`[${this.callSid}] websocket error:`, error);
  }

  private sendText(token: string, last: boolean): void {
    this.ws?.send(JSON.stringify({ type: "text", token, last, interruptible: true }));
  }
}
