# Crypto Hotline

A Bahasa Indonesia voice AI hotline that answers crypto price questions over the phone. Call the number, ask *"harga XRP berapa?"* or *"500 XRP jadi berapa rupiah?"*, and the agent answers by voice.

Built for the **Twilio Voice AI Hackathon 2027 — Track 1: The Voice AI Agent** by [Syahru Ilmi](https://devpost.com/syahruali24) (solo).

## How it works

```
Caller ──phone──▶ Twilio number ──TwiML──▶ this server (/twiml)
                                        │
                                        ▼
                              Conversation Relay (WebSocket /relay)
                              Twilio does STT + TTS; we do the thinking
                                        │
                                        ▼
                              Groq LLM (gpt-oss-120b, free tier)
                              with tools: get_crypto_price, convert_crypto
                                        │
                                        ▼
                              CoinGecko free API (USD + IDR, 24h change)
```

- **Voice:** Twilio Conversation Relay — real-time speech recognition and text-to-speech over a persistent WebSocket. Our server receives `setup` / `prompt` / `dtmf` / `interrupt` messages and replies with `text` tokens that Twilio speaks.
- **Brain:** Groq free tier (`openai/gpt-oss-120b`) via its OpenAI-compatible API, with function calling. The system prompt is Bahasa Indonesia; answers are short (1–3 sentences) and speakable.
- **Prices:** CoinGecko free API (no key), cached 30s. 15 coins: BTC, ETH, XRP, SOL, BNB, DOGE, USDT, ADA, TRX, LTC, LINK, DOT, AVAX, SHIB, TON. IDR comes from CoinGecko, with a free FX fallback.
- **Extras:** press `1` during a call to hear the last answer again; the agent stops generating when the caller interrupts.

## Run locally

```bash
cp .env.example .env   # fill in GROQ_API_KEY (free key from console.groq.com)
npm install
npm run dev            # or: npm run build && npm start
```

Endpoints: `GET /health`, `GET /`, `POST /twiml`, `ws://localhost:3000/relay`.

## Simulate a call (no Twilio needed)

```bash
npm run simulate -- "harga XRP berapa?" "500 XRP berapa rupiah?" "berapa harga bitcoin hari ini?"
```

This opens a WebSocket to `/relay`, sends `setup` + `prompt` messages exactly like Twilio would, and prints the spoken replies.

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `PORT` | no | `3000` | Set by the host in production |
| `PUBLIC_BASE_URL` | yes (prod) | `http://localhost:3000` | Public URL; builds the `wss://…/relay` URL in TwiML |
| `GROQ_API_KEY` | yes | — | Free Groq key, never commit it |
| `GROQ_BASE_URL` | no | `https://api.groq.com/openai/v1` | OpenAI-compatible endpoint |
| `GROQ_MODEL` | no | `openai/gpt-oss-120b` | |
| `TWILIO_ACCOUNT_SID` | for live calls | — | |
| `TWILIO_AUTH_TOKEN` | for live calls | — | Also used for optional signature validation |
| `TWILIO_PHONE_NUMBER` | for live calls | — | The hotline number, for reference |
| `TWILIO_VALIDATE_SIGNATURE` | no | `false` | Set `true` to enforce `X-Twilio-Signature` on WS upgrades |
| `TWILIO_TTS_VOICE` | no | `Google.id-ID-Standard-A` | Google TTS voice for Indonesian |

## Hosting

Conversation Relay needs a **persistent WebSocket** (`wss://`) that stays up — serverless hosts (Vercel, Netlify Functions) cannot do this. Evaluated 2 Dec 2026:

| Host | Cost | Persistent WS? | Verdict |
|---|---|---|---|
| **Render (Free)** | **$0, no card** | Yes, but sleeps after 15 min idle; ~1 min cold start | ✅ **Recommended** — see keep-alive note below |
| Fly.io (Free plan, relaunched Nov 2026) | $5/mo usage, **card required** for the monthly $5; $1/7-day trial without a card | Yes, no sleep (shared-cpu-1x 256 MB ≈ $2.19/mo fits in $5) | Alternative if a card is ever added. **Cliff risk:** crossing $5 bills the whole month from $0. `fly.toml` included. |
| Railway | $5 trial credit only, no ongoing free tier | Sleeps | ❌ Not free long-term |
| Vercel / Netlify | Free | ❌ Serverless — no long-lived WebSocket | ❌ Unsuitable for Conversation Relay |

**Render keep-alive:** a free Render web service gets 750 instance hours/month — one service running 24/7 uses ~720h, so it fits. It spins down after 15 minutes without inbound traffic, and a sleeping service would miss incoming calls (Twilio's webhook times out long before the ~1 min cold start finishes). Fix: ping `GET /health` every 10 minutes with a free uptime monitor (e.g. UptimeRobot free plan). That inbound traffic resets the idle timer and the service stays awake. If the monitor ever stops, the first call after 15 idle minutes may fail — re-ping and retry.

Deploy to Render from this repo with `render.yaml` (or Dashboard → New Web Service → this repo, Free plan). Set `GROQ_API_KEY` and `PUBLIC_BASE_URL` in the dashboard. Then point the Twilio number's voice webhook at `POST {PUBLIC_BASE_URL}/twiml`.

## Live call setup (needs Twilio account — not done yet)

1. Create a free Twilio trial account (no card; 30 days; 75 voice minutes).
2. Request the **$25 hackathon promo code** by **22 Jan 2027 12:00 PT** (credit request form; first-come first-served; no fulfilment 23 Dec 2026–4 Jan 2027). **Conversation Relay is NOT available on trial accounts** — the promo-code upgrade is required for this project to work at all.
3. In the Twilio Console, accept the Predictive and Generative AI/ML Features Addendum (Voice → Settings) and complete Conversation Relay onboarding.
4. Get a phone number, set its voice webhook to `POST {PUBLIC_BASE_URL}/twiml`.
5. Call it and ask about crypto prices.

See [STATUS.md](STATUS.md) for what is done, what is blocked, and the exact next steps.

## License

MIT — see [LICENSE](LICENSE).
