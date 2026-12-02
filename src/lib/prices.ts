/**
 * Current prices for crypto and stocks, in US dollars.
 *
 * Only the symbols are sent (for example BTC or VTI), never how much you
 * hold. Prices are fetched when the Accounts screen opens and reused for a
 * few minutes, so saving a form does not fetch them again.
 *
 * Crypto: CoinGecko's free public API. Stocks: Yahoo Finance's public chart
 * data, which can be about 15 minutes behind. Neither needs a key.
 */

export type PriceKind = "crypto" | "stocks";
export type Prices = Map<string, number>;

const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; price: number }>();

export async function getPrices(kind: PriceKind, symbols: string[]): Promise<Prices> {
  const now = Date.now();
  const prices: Prices = new Map();
  const missing: string[] = [];
  for (const symbol of new Set(symbols)) {
    const hit = cache.get(`${kind}:${symbol}`);
    if (hit && now - hit.at < CACHE_MS) prices.set(symbol, hit.price);
    else missing.push(symbol);
  }
  if (missing.length > 0) {
    const fresh = kind === "crypto" ? await fetchCrypto(missing) : await fetchStocks(missing);
    for (const [symbol, price] of fresh) {
      cache.set(`${kind}:${symbol}`, { at: now, price });
      prices.set(symbol, price);
    }
  }
  return prices;
}

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null; // Offline or blocked: the screen says the price is unavailable.
  }
}

async function fetchCrypto(symbols: string[]): Promise<Prices> {
  const list = symbols.map((s) => s.toLowerCase()).join(",");
  const data = await getJson(
    `https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&symbols=${encodeURIComponent(list)}`,
  );
  return parseCoinGecko(data);
}

async function fetchStocks(symbols: string[]): Promise<Prices> {
  const results = await Promise.all(
    symbols.map((s) =>
      getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=1d&interval=1d`),
    ),
  );
  const prices: Prices = new Map();
  results.forEach((data, i) => {
    const price = parseYahooChart(data);
    if (price !== null) prices.set(symbols[i], price);
  });
  return prices;
}

/** {"btc":{"usd":59875}} -> BTC = 59875 */
export function parseCoinGecko(data: unknown): Prices {
  const prices: Prices = new Map();
  if (!data || typeof data !== "object") return prices;
  for (const [symbol, value] of Object.entries(data)) {
    const usd = (value as { usd?: unknown })?.usd;
    if (typeof usd === "number" && Number.isFinite(usd)) prices.set(symbol.toUpperCase(), usd);
  }
  return prices;
}

/** Yahoo chart JSON -> regularMarketPrice, or null. */
export function parseYahooChart(data: unknown): number | null {
  const meta = (data as { chart?: { result?: { meta?: { regularMarketPrice?: unknown } }[] } })
    ?.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  return typeof price === "number" && Number.isFinite(price) ? price : null;
}

/** "0.5" coins at $59,875.00 -> 2993750 cents. */
export function valueCents(quantity: string, price: number): number {
  return Math.round(Number(quantity) * price * 100);
}

/** A quantity you can type: a positive number with up to 10 decimals. */
export function parseQuantity(input: string): string | null {
  const text = input.trim().replace(/,/g, "");
  if (!/^\d*(\.\d{0,10})?$/.test(text) || !/\d/.test(text)) return null;
  return text;
}

/** BTC, VTI, BRK-B, BRK.B */
export function parseSymbol(input: string): string | null {
  const text = input.trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(text) ? text : null;
}

/** Largest dollar value first; holdings without a price go last, by symbol. */
export function sortByValue<T extends { symbol: string; quantity: string }>(
  rows: T[],
  prices: Prices,
): T[] {
  const value = (r: T) => {
    const price = prices.get(r.symbol);
    return price === undefined ? -1 : valueCents(r.quantity, price);
  };
  return [...rows].sort((a, b) => value(b) - value(a) || a.symbol.localeCompare(b.symbol));
}
