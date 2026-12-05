/**
 * LLM client — Groq free tier via its OpenAI-compatible Chat Completions API.
 * Model: openai/gpt-oss-120b (default). The key comes from GROQ_API_KEY only.
 *
 * The agent gets two tools:
 *   - get_crypto_price: live price of one coin (USD + IDR + 24h change)
 *   - convert_crypto: convert an amount of a coin to USD and IDR
 * Tool calls loop up to 3 rounds, then the final text answer is returned.
 */

import { FALLBACK_NO_PRICE, FALLBACK_UNKNOWN_COIN, SYSTEM_PROMPT } from "./prompt.js";
import {
  SUPPORTED_COINS,
  convertCoin,
  getCoinPrice,
  resolveCoin,
} from "./prices.js";

/** Minimal LLM config — supplied by the caller (Node config or Worker env). */
export interface LlmConfig {
  groqApiKey: string;
  groqBaseUrl: string;
  groqModel: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface AgentReply {
  /** Final spoken answer (Indonesian). */
  text: string;
  /** Tool calls made during this turn, for logging/debugging. */
  toolCalls: { name: string; args: Record<string, unknown>; ok: boolean }[];
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_crypto_price",
      description:
        "Get the live price of one cryptocurrency in US dollars and Indonesian rupiah, plus its 24h price change in percent.",
      parameters: {
        type: "object",
        properties: {
          coin: {
            type: "string",
            description:
              "Coin name or symbol as the caller said it, e.g. 'XRP', 'bitcoin', 'solana'.",
          },
        },
        required: ["coin"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "convert_crypto",
      description:
        "Convert an amount of a cryptocurrency to US dollars and Indonesian rupiah.",
      parameters: {
        type: "object",
        properties: {
          coin: {
            type: "string",
            description: "Coin name or symbol, e.g. 'XRP', 'bitcoin'.",
          },
          amount: {
            type: "number",
            description: "Amount of the coin to convert, e.g. 500 for '500 XRP'.",
          },
        },
        required: ["coin", "amount"],
      },
    },
  },
];

async function runTool(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === "get_crypto_price") {
    const coinWord = String(args.coin ?? "");
    if (!resolveCoin(coinWord)) {
      return JSON.stringify({
        error: "unknown_coin",
        message: `Coin "${coinWord}" is not supported. Supported: ${SUPPORTED_COINS.join(", ")}`,
      });
    }
    const price = await getCoinPrice(coinWord);
    if (!price) return JSON.stringify({ error: "price_unavailable" });
    return JSON.stringify({
      coin: price.name,
      symbol: price.symbol,
      usd: price.usd,
      idr: price.idr,
      change_24h_percent: Number(price.change24h.toFixed(2)),
    });
  }
  if (name === "convert_crypto") {
    const coinWord = String(args.coin ?? "");
    const amount = Number(args.amount);
    if (!resolveCoin(coinWord)) {
      return JSON.stringify({
        error: "unknown_coin",
        message: `Coin "${coinWord}" is not supported. Supported: ${SUPPORTED_COINS.join(", ")}`,
      });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return JSON.stringify({ error: "invalid_amount" });
    }
    const result = await convertCoin(coinWord, amount);
    if (!result) return JSON.stringify({ error: "price_unavailable" });
    return JSON.stringify({
      coin: result.coin.name,
      symbol: result.coin.symbol,
      amount: result.amount,
      usd: result.usd,
      idr: result.idr,
      change_24h_percent: Number(result.coin.change24h.toFixed(2)),
    });
  }
  return JSON.stringify({ error: "unknown_tool" });
}

/**
 * One agent turn: user transcript in, spoken Indonesian answer out.
 * `history` is the conversation so far (mutated in place).
 * `signal` aborts the request (used when the caller interrupts).
 */
export async function agentReply(
  history: ChatMessage[],
  userText: string,
  cfg: LlmConfig,
  signal?: AbortSignal,
): Promise<AgentReply> {
  if (!cfg.groqApiKey) {
    return { text: FALLBACK_NO_PRICE, toolCalls: [] };
  }

  history.push({ role: "user", content: userText });
  const toolCallsLog: AgentReply["toolCalls"] = [];

  for (let round = 0; round < 3; round++) {
    const res = await fetch(`${cfg.groqBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.groqApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: cfg.groqModel,
        messages: [{ role: "system", content: SYSTEM_PROMPT }, ...history],
        tools: TOOLS,
        tool_choice: "auto",
        temperature: 0.3,
        max_tokens: 512,
      }),
      signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[llm] Groq HTTP ${res.status}: ${body.slice(0, 300)}`);
      history.push({ role: "assistant", content: FALLBACK_NO_PRICE });
      return { text: FALLBACK_NO_PRICE, toolCalls: toolCallsLog };
    }

    const json = (await res.json()) as {
      choices?: { message?: ChatMessage }[];
    };
    const message = json.choices?.[0]?.message;
    if (!message) {
      history.push({ role: "assistant", content: FALLBACK_NO_PRICE });
      return { text: FALLBACK_NO_PRICE, toolCalls: toolCallsLog };
    }

    const calls = message.tool_calls ?? [];
    if (calls.length === 0) {
      const text = (message.content ?? "").trim() || FALLBACK_NO_PRICE;
      history.push({ role: "assistant", content: text });
      return { text, toolCalls: toolCallsLog };
    }

    history.push(message);
    for (const call of calls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
      } catch {
        args = {};
      }
      try {
        const result = await runTool(call.function.name, args);
        toolCallsLog.push({ name: call.function.name, args, ok: true });
        history.push({
          role: "tool",
          tool_call_id: call.id,
          name: call.function.name,
          content: result,
        });
      } catch (err) {
        console.error(`[llm] tool ${call.function.name} failed:`, err);
        toolCallsLog.push({ name: call.function.name, args, ok: false });
        history.push({
          role: "tool",
          tool_call_id: call.id,
          name: call.function.name,
          content: JSON.stringify({ error: "price_unavailable" }),
        });
      }
    }
    // Loop: let the model answer with the tool results in context.
  }

  history.push({ role: "assistant", content: FALLBACK_NO_PRICE });
  return { text: FALLBACK_NO_PRICE, toolCalls: toolCallsLog };
}

/** Exposed for the "unknown coin" fallback used by tests and the relay. */
export const fallbacks = { FALLBACK_NO_PRICE, FALLBACK_UNKNOWN_COIN };
