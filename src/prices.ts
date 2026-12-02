/**
 * Live crypto prices via the CoinGecko free API (no key required).
 * https://www.coingecko.com/en/api/documentation
 *
 * Free-tier rate limit is low (~5-30 calls/min), so results are cached
 * for 30 seconds. USD->IDR comes from CoinGecko directly (vs_currencies=idr);
 * if IDR is missing we fall back to the free exchangerate-api endpoint.
 */

export interface CoinPrice {
  /** CoinGecko id, e.g. "bitcoin" */
  id: string;
  symbol: string;
  name: string;
  usd: number;
  idr: number;
  /** 24h price change in percent (USD basis) */
  change24h: number;
}

/** Coins the hotline knows, keyed by every alias a caller might say. */
export const COIN_ALIASES: Record<string, { id: string; symbol: string; name: string }> = {
  btc: { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
  bitcoin: { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
  eth: { id: "ethereum", symbol: "ETH", name: "Ethereum" },
  ethereum: { id: "ethereum", symbol: "ETH", name: "Ethereum" },
  ether: { id: "ethereum", symbol: "ETH", name: "Ethereum" },
  xrp: { id: "ripple", symbol: "XRP", name: "XRP" },
  ripple: { id: "ripple", symbol: "XRP", name: "XRP" },
  sol: { id: "solana", symbol: "SOL", name: "Solana" },
  solana: { id: "solana", symbol: "SOL", name: "Solana" },
  bnb: { id: "binancecoin", symbol: "BNB", name: "BNB" },
  binance: { id: "binancecoin", symbol: "BNB", name: "BNB" },
  doge: { id: "dogecoin", symbol: "DOGE", name: "Dogecoin" },
  dogecoin: { id: "dogecoin", symbol: "DOGE", name: "Dogecoin" },
  usdt: { id: "tether", symbol: "USDT", name: "Tether" },
  tether: { id: "tether", symbol: "USDT", name: "Tether" },
  ada: { id: "cardano", symbol: "ADA", name: "Cardano" },
  cardano: { id: "cardano", symbol: "ADA", name: "Cardano" },
  trx: { id: "tron", symbol: "TRX", name: "TRON" },
  tron: { id: "tron", symbol: "TRX", name: "TRON" },
  ltc: { id: "litecoin", symbol: "LTC", name: "Litecoin" },
  litecoin: { id: "litecoin", symbol: "LTC", name: "Litecoin" },
  link: { id: "chainlink", symbol: "LINK", name: "Chainlink" },
  chainlink: { id: "chainlink", symbol: "LINK", name: "Chainlink" },
  dot: { id: "polkadot", symbol: "DOT", name: "Polkadot" },
  polkadot: { id: "polkadot", symbol: "DOT", name: "Polkadot" },
  avax: { id: "avalanche-2", symbol: "AVAX", name: "Avalanche" },
  avalanche: { id: "avalanche-2", symbol: "AVAX", name: "Avalanche" },
  shib: { id: "shiba-inu", symbol: "SHIB", name: "Shiba Inu" },
  "shiba-inu": { id: "shiba-inu", symbol: "SHIB", name: "Shiba Inu" },
  ton: { id: "the-open-network", symbol: "TON", name: "Toncoin" },
  toncoin: { id: "the-open-network", symbol: "TON", name: "Toncoin" },
};

export const SUPPORTED_COINS: string[] = [
  "Bitcoin (BTC)",
  "Ethereum (ETH)",
  "XRP",
  "Solana (SOL)",
  "BNB",
  "Dogecoin (DOGE)",
  "Tether (USDT)",
  "Cardano (ADA)",
  "TRON (TRX)",
  "Litecoin (LTC)",
  "Chainlink (LINK)",
  "Polkadot (DOT)",
  "Avalanche (AVAX)",
  "Shiba Inu (SHIB)",
  "Toncoin (TON)",
];

const COINGECKO_URL = "https://api.coingecko.com/api/v3/simple/price";
const FX_URL = "https://open.er-api.com/v6/latest/USD";
const CACHE_TTL_MS = 30_000;

interface CacheEntry {
  at: number;
  data: Map<string, CoinPrice>;
}
let cache: CacheEntry | null = null;

async function fetchUsdIdrRate(): Promise<number | null> {
  try {
    const res = await fetch(FX_URL, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { rates?: { IDR?: number } };
    return typeof json?.rates?.IDR === "number" ? json.rates.IDR : null;
  } catch {
    return null;
  }
}

/**
 * Fetch live prices for the given CoinGecko ids.
 * Returns a map id -> CoinPrice. Throws on network/API failure.
 */
export async function fetchPrices(ids: string[]): Promise<Map<string, CoinPrice>> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_TTL_MS) {
    const hit = new Map<string, CoinPrice>();
    for (const id of ids) {
      const p = cache.data.get(id);
      if (p) hit.set(id, p);
    }
    if (hit.size === ids.length) return hit;
  }

  const uniqueIds = [...new Set(ids)].join(",");
  const url =
    `${COINGECKO_URL}?ids=${encodeURIComponent(uniqueIds)}` +
    `&vs_currencies=usd,idr&include_24hr_change=true`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    throw new Error(`CoinGecko request failed: HTTP ${res.status}`);
  }
  const json = (await res.json()) as Record<
    string,
    { usd?: number; idr?: number; usd_24h_change?: number }
  >;

  // If CoinGecko did not return IDR values, convert from USD with a free FX rate.
  const needsFx = Object.values(json).some((v) => typeof v.idr !== "number");
  const fxRate = needsFx ? await fetchUsdIdrRate() : null;

  const out = new Map<string, CoinPrice>();
  for (const [id, v] of Object.entries(json)) {
    if (typeof v.usd !== "number") continue;
    const idr =
      typeof v.idr === "number" ? v.idr : fxRate !== null ? v.usd * fxRate : NaN;
    if (!Number.isFinite(idr)) continue;
    const alias = Object.values(COIN_ALIASES).find((c) => c.id === id);
    out.set(id, {
      id,
      symbol: alias?.symbol ?? id.toUpperCase(),
      name: alias?.name ?? id,
      usd: v.usd,
      idr,
      change24h: typeof v.usd_24h_change === "number" ? v.usd_24h_change : 0,
    });
  }
  if (out.size === 0) throw new Error("CoinGecko returned no usable prices");

  cache = { at: now, data: new Map([...(cache?.data ?? []), ...out]) };
  return out;
}

/** Resolve a caller-spoken coin word to a known coin, or null if unknown. */
export function resolveCoin(word: string): { id: string; symbol: string; name: string } | null {
  const key = word.trim().toLowerCase();
  return COIN_ALIASES[key] ?? null;
}

/** Price of one coin, or null when the coin is not supported. Throws on API failure. */
export async function getCoinPrice(word: string): Promise<CoinPrice | null> {
  const coin = resolveCoin(word);
  if (!coin) return null;
  const prices = await fetchPrices([coin.id]);
  return prices.get(coin.id) ?? null;
}

/** Convert an amount of a coin to USD and IDR. Null when the coin is unknown. */
export async function convertCoin(
  word: string,
  amount: number,
): Promise<{ coin: CoinPrice; amount: number; usd: number; idr: number } | null> {
  const coin = await getCoinPrice(word);
  if (!coin) return null;
  return { coin, amount, usd: amount * coin.usd, idr: amount * coin.idr };
}

/** Format a number the way Indonesians read it: 1.234.567,89 */
export function formatId(n: number, decimals = 0): string {
  return n.toLocaleString("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
