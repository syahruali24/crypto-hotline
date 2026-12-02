# STATUS — Crypto Hotline (v0.1.0, 2 Dec 2026)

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
**Render free tier** ($0, no card, 750 instance h/month) + a free uptime
monitor pinging `/health` every 10 min. Fly.io's relaunched Free plan
($5/mo, no sleep) is the better host technically, but it needs a credit card
on file and has a billing cliff past $5 — not free-only safe. Railway has no
ongoing free tier; Vercel cannot hold the persistent WebSocket that
Conversation Relay requires.
