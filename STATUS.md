# STATUS — Crypto Hotline (v0.1.0, 2 Dec 2026)

## Update — Cloudflare Workers port (5 Dec 2026)
- [x] **Ported to Cloudflare Workers + Durable Objects** (`cloudflare/`):
      Worker entry `src/worker.ts` (same HTTP routes + TwiML), Durable Object
      `src/relay-do.ts` (one DO instance per call, hibernating WebSocket —
      no sleep, no monthly hour cap). Shared logic (`src/llm.ts`,
      `src/prices.ts`, `src/prompt.ts`) reused unchanged except `agentReply`
      now takes its LLM config as a parameter (Node server still builds).
- [x] Typecheck clean (`npx tsc --noEmit` in `cloudflare/`, `npm run build`
      at repo root). Local smoke test via `wrangler dev`: `GET /health` 200,
      `POST /twiml` returns valid Conversation Relay TwiML, `GET /relay`
      without upgrade correctly 400.
- [ ] **Deploy** — needs a free Cloudflare account (Google sign-in, no card):
      `wrangler login`, `wrangler deploy`, then set secret `GROQ_API_KEY`
      (user types it himself; never in chat). `PUBLIC_BASE_URL` defaults to
      the Worker origin, no env needed.
- [ ] **Twilio wiring** — TwiML App "Crypto Hotline", Voice URL
      `<Worker URL>/twiml` (HTTP POST), number **+1 510 974 7228** pointed at
      it. No call test before the GROQ key is set.
- Why Cloudflare: Render / Koyeb / Hugging Face / Replit / Sevalla / Qoddi
      all failed 5 Dec — every one needs a card on file (Syahru has no
      global-payment card). Cloudflare Workers Free needs no card.
- Twilio account state (5 Dec): account active, **$25 promo redeemed**,
      AI Features Addendum accepted, compliance profile approved, US number
      **+1 510 974 7228** bought ($1.15/mo) and active. Only deploy + wiring
      + GROQ key + call test remain before the demo video.

## Done
- [x] Research: Twilio Conversation Relay protocol read from the official docs
      (setup / prompt / dtmf / interrupt / info / error in; text / play /
      sendDigits / language / config / end out; TwiML `<ConversationRelay>`).
- [x] Hackathon rules read (https://twilio.devpost.com/rules).
- [x] Repo scaffolded: Node.js 20+ / TypeScript, `ws` only runtime dependency.
- [x] Server: `GET /health`, `GET /`, `POST /twiml` (Conversation Relay TwiML,
      Indonesian, Google TTS `Google.id-ID-Standard-A`), `POST /call-ended`,
      WebSocket `/relay` with optional `X-Twilio-Signature` validation.
- [x] Relay session handler: answers only on final prompts (`last: true`),
      aborts in-flight LLM work on `interrupt`, DTMF `1` repeats the last answer.
- [x] LLM: Groq free tier (`openai/gpt-oss-120b`) via OpenAI-compatible Chat
      Completions, with tool calling (`get_crypto_price`, `convert_crypto`),
      up to 3 tool rounds. Bahasa Indonesia system prompt (short, speakable
      answers; never invents prices).
- [x] Prices: CoinGecko free API (no key), 15 coins, USD + IDR + 24h change,
      30s cache, free FX fallback (open.er-api.com) if IDR is missing.
- [x] Local simulation script (`npm run simulate`) that replays a Conversation
      Relay session over WebSocket without any Twilio account.
- [x] Deploy configs: `render.yaml` (recommended free host) + `Dockerfile` +
      `fly.toml` (alternative). README documents the hosting tradeoff.
- [x] Public GitHub repo: https://github.com/syahruali24/crypto-hotline (MIT).

## Tested locally (2 Dec 2026)
- `npm run build` — TypeScript compiles clean.
- `GET /health` and `POST /twiml` — verified with curl.
- Simulated calls (script above) with a live Groq key + live CoinGecko:
  - "harga XRP berapa?" → "XRP sekarang sekitar tujuh belas ribu tiga ratus lima puluh delapan rupiah, atau kurang lebih satu dolar. Turun sekitar satu koma tiga lima persen dalam 24 jam terakhir." (tool: get_crypto_price)
  - "500 XRP berapa rupiah?" → "500 XRP setara dengan sekitar delapan juta enam ratus tujuh puluh sembilan ribu rupiah." (tool: convert_crypto; 500 × 17.358 = 8.679.000 ✓)
  - "berapa harga bitcoin hari ini, naik atau turun?" → "Bitcoin sekarang sekitar satu miliar seratus enam juta rupiah, atau enam puluh ribu tujuh puluh lima dolar. Turun sekitar satu koma delapan dua persen dalam 24 jam terakhir." (tool: get_crypto_price)
  - "harga PEPE berapa?" (unsupported coin) → graceful reply listing all 15 supported coins.
  - "harga solana berapa?" → SOL ≈ $72 / Rp 1.338.113, down ~1,43% 24h.
- Interrupt/DTMF test (`scripts/test-interrupt.mjs`): interrupting mid-turn sends
  0 text tokens (in-flight LLM request aborted); DTMF `1` repeats the last
  answer verbatim. All passed.

## NOT done / blocked on Twilio credentials
- [ ] **Twilio trial account** — not created yet (needs Syahru's phone number).
      Free, no card, 30-day expiry, 75 voice minutes.
- [ ] **$25 promo code** — request by **22 Jan 2027 12:00 PT** via the credit
      request form. ⚠️ **Conversation Relay does NOT work on trial accounts** —
      the promo-code upgrade is required before any live call can work.
- [ ] **Conversation Relay onboarding** — accept the AI Features Addendum and
      complete onboarding in the Twilio Console.
- [ ] **Deploy** to Render free tier (set `GROQ_API_KEY`, `PUBLIC_BASE_URL`),
      add a free uptime monitor pinging `/health` every 10 min (keeps the
      free service awake; see README "Hosting").
- [ ] **Phone number** — get one on the upgraded account, point its voice
      webhook at `POST {PUBLIC_BASE_URL}/twiml`.
- [ ] **Live call test** — call the number, ask the three test questions,
      confirm the spoken answers and the interruption behavior.
- [ ] **Demo video < 3 min** (public on YouTube, English narration or subtitles)
      showing a real phone call to the hotline.
- [ ] **Submit on Devpost by 26 Jan 2027 08:00 WIB** — public repo URL,
      description, video link, phone number. Keep the hotline live and free
      for judges until the judging period ends **16 Feb 2027**.

## Hosting recommendation
**Cloudflare Workers Free + Durable Objects** ($0, no card, 100k requests/day,
hibernating WebSocket stays open while idle — no sleep, no hour cap, so the
number stays live for judges until 16 Feb 2027). Render free tier was the
original pick but requires a card on file, which Syahru does not have.
Fly.io / Railway / Koyeb / Sevalla / Qoddi all have the same card gate.
Vercel cannot hold the persistent WebSocket that Conversation Relay requires.
