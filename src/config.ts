/**
 * Configuration — everything comes from environment variables.
 * No secret is ever hard-coded here.
 */

export interface Config {
  port: number;
  publicBaseUrl: string;
  groqApiKey: string;
  groqBaseUrl: string;
  groqModel: string;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioPhoneNumber: string;
  twilioValidateSignature: boolean;
  twilioTtsVoice: string;
}

function env(name: string, fallback = ""): string {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

export const config: Config = {
  port: Number(env("PORT", "3000")),
  publicBaseUrl: env("PUBLIC_BASE_URL", "http://localhost:3000").replace(/\/$/, ""),
  groqApiKey: env("GROQ_API_KEY"),
  groqBaseUrl: env("GROQ_BASE_URL", "https://api.groq.com/openai/v1").replace(/\/$/, ""),
  groqModel: env("GROQ_MODEL", "openai/gpt-oss-120b"),
  twilioAccountSid: env("TWILIO_ACCOUNT_SID"),
  twilioAuthToken: env("TWILIO_AUTH_TOKEN"),
  twilioPhoneNumber: env("TWILIO_PHONE_NUMBER"),
  twilioValidateSignature: env("TWILIO_VALIDATE_SIGNATURE", "false") === "true",
  twilioTtsVoice: env("TWILIO_TTS_VOICE", "Google.id-ID-Standard-A"),
};

/** WebSocket URL Twilio should connect to for Conversation Relay. */
export function relayWebSocketUrl(): string {
  return config.publicBaseUrl.replace(/^http/, "ws") + "/relay";
}
