/**
 * Worker environment bindings.
 * Secrets (set with `wrangler secret put`, never committed):
 *   GROQ_API_KEY        — required for live answers
 *   TWILIO_AUTH_TOKEN   — required only if TWILIO_VALIDATE_SIGNATURE=true
 * Vars (wrangler.toml [vars] or dashboard):
 *   GROQ_BASE_URL, GROQ_MODEL, TWILIO_TTS_VOICE, TWILIO_VALIDATE_SIGNATURE
 *   PUBLIC_BASE_URL     — optional override; defaults to the Worker origin
 */

import type { LlmConfig } from "../../src/llm.js";

export interface Env {
  RELAY_SESSION: DurableObjectNamespace;
  GROQ_API_KEY?: string;
  GROQ_BASE_URL?: string;
  GROQ_MODEL?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_VALIDATE_SIGNATURE?: string;
  TWILIO_TTS_VOICE?: string;
  PUBLIC_BASE_URL?: string;
}

export interface CfConfig extends LlmConfig {
  publicBaseUrl: string;
  twilioAuthToken: string;
  twilioValidateSignature: boolean;
  twilioTtsVoice: string;
}

export function getConfig(env: Env, request?: Request): CfConfig {
  const origin = request ? new URL(request.url).origin : "";
  return {
    groqApiKey: env.GROQ_API_KEY ?? "",
    groqBaseUrl: (env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1").replace(/\/$/, ""),
    groqModel: env.GROQ_MODEL ?? "openai/gpt-oss-120b",
    publicBaseUrl: (env.PUBLIC_BASE_URL ?? origin).replace(/\/$/, ""),
    twilioAuthToken: env.TWILIO_AUTH_TOKEN ?? "",
    twilioValidateSignature: env.TWILIO_VALIDATE_SIGNATURE === "true",
    twilioTtsVoice: env.TWILIO_TTS_VOICE ?? "Google.id-ID-Standard-A",
  };
}

/** WebSocket URL Twilio should connect to for Conversation Relay. */
export function relayWebSocketUrl(publicBaseUrl: string): string {
  return publicBaseUrl.replace(/^http/, "ws") + "/relay";
}
