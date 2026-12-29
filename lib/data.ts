import type { Contract } from './gamma';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36';

async function fetchCboe(symbol: string): Promise<{ spot: number; contracts: Contract[]; source: string }> {
  const res = await fetch(`https://cdn.cboe.com/api/global/delayed_quotes/options/${symbol}.json`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' }, next: { revalidate: 60 },
  });
  if (!res.ok) throw new Error(`CBOE ${res.status}`);
  const j: any = await res.json();
  const d = j.data;
  const contracts: Contract[] = [];
  for (const o of d.options || []) {
    const m = /^([A-Z]+)(\d{6})([CP])(\d{8})$/.exec(o.option || '');
    if (!m) continue;
    const [, , ymd, cp, strikeRaw] = m;
    const expiry = Date.UTC(2000 + +ymd.slice(0, 2), +ymd.slice(2, 4) - 1, +ymd.slice(4, 6), 21) / 1000;
    contracts.push({
      strike: +strikeRaw / 1000, type: cp === 'C' ? 'call' : 'put', expiry,
      oi: o.open_interest || 0, volume: o.volume || 0, iv: o.iv || 0,
      bid: o.bid || 0, ask: o.ask || 0, last: o.last_trade_price || 0,
    });
  }
  if (!contracts.length) throw new Error('CBOE empty chain');
  return { spot: d.current_price, contracts, source: 'CBOE delayed quotes (about 15 min delayed)' };
}

async function fetchYahoo(symbol: string): Promise<{ spot: number; contracts: Contract[]; source: string }> {
  // Yahoo needs a cookie + crumb for the options endpoint.
  const fc = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, redirect: 'manual' }).catch(() => null);
  const cookie = (fc?.headers.get('set-cookie') || '').split(';')[0];
  const crumbRes = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, Cookie: cookie } });
  const crumb = (await crumbRes.text()).trim();
  const headers = { 'User-Agent': UA, Cookie: cookie };
  const base = `https://query2.finance.yahoo.com/v7/finance/options/${symbol}?crumb=${encodeURIComponent(crumb)}`;
  const first: any = await (await fetch(base, { headers, next: { revalidate: 60 } })).json();
  const result = first?.optionChain?.result?.[0];
  if (!result) throw new Error('Yahoo options unavailable');
  const spot = result.quote.regularMarketPrice;
  const now = Date.now() / 1000;
  // Nearest 6 expiries (covers 0DTE through roughly 2 weeks for SPY)
  const expiries: number[] = (result.expirationDates || []).filter((e: number) => e > now - 86400).slice(0, 6);
  const contracts: Contract[] = [];
  const addChain = (chain: any) => {
    for (const [type, arr] of [['call', chain.calls], ['put', chain.puts]] as const) {
      for (const o of arr || []) contracts.push({
        strike: o.strike, type, expiry: o.expiration, oi: o.openInterest || 0,
        volume: o.volume || 0, iv: o.impliedVolatility || 0, bid: o.bid || 0, ask: o.ask || 0, last: o.lastPrice || 0,
      });
    }
  };
  addChain(result.options[0]);
  for (const e of expiries.slice(1)) {
    try {
      const j: any = await (await fetch(`${base}&date=${e}`, { headers, next: { revalidate: 60 } })).json();
      const ch = j?.optionChain?.result?.[0]?.options?.[0];
      if (ch) addChain(ch);
    } catch { /* skip expiry */ }
  }
  if (!contracts.length) throw new Error('Yahoo empty chain');
  return { spot, contracts, source: 'Yahoo Finance options chain (delayed, greeks computed here)' };
}

// Tradier: used whenever TRADIER_TOKEN is set. Greeks and IV need a production token,
// the sandbox does not return them.
const MAX_EXPIRIES = 10;

async function tradier(path: string, params: Record<string, string>): Promise<any> {
  const base = (process.env.TRADIER_BASE_URL || 'https://api.tradier.com/v1').replace(/\/$/, '');
  const res = await fetch(`${base}${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${process.env.TRADIER_TOKEN?.trim()}`, Accept: 'application/json' },
    next: { revalidate: 60 },
  });
  if (res.status === 401) throw new Error('Tradier rejected the token, check TRADIER_TOKEN');
  if (!res.ok && (await res.text()).startsWith('Quota Violation')) throw new Error('Tradier rate limit reached');
  if (!res.ok) throw new Error(`Tradier ${path} returned ${res.status}`);
  return res.json();
}

// Tradier returns a bare object instead of an array when there is only one item.
function list<T>(x: T | T[] | null | undefined): T[] { return x == null ? [] : Array.isArray(x) ? x : [x]; }

async function tradierQuote(symbol: string): Promise<any> {
  const j = await tradier('/markets/quotes', { symbols: symbol });
  const q = list<any>(j?.quotes?.quote)[0];
  if (!q?.last) throw new Error(`Tradier has no quote for ${symbol}`);
  return q;
}

async function fetchTradier(symbol: string): Promise<{ spot: number; contracts: Contract[]; source: string }> {
  const [quote, exp] = await Promise.all([
    tradierQuote(symbol),
    tradier('/markets/options/expirations', { symbol }),
  ]);
  const dates = list<string>(exp?.expirations?.date).slice(0, MAX_EXPIRIES);
  if (!dates.length) throw new Error(`Tradier has no option expirations for ${symbol}`);
  const chains = await Promise.all(dates.map(expiration => tradier('/markets/options/chains', { symbol, expiration, greeks: 'true' })));
  const contracts: Contract[] = [];
  for (const chain of chains) {
    for (const o of list<any>(chain?.options?.option)) {
      const [y, m, d] = o.expiration_date.split('-').map(Number);
      contracts.push({
        strike: o.strike, type: o.option_type === 'call' ? 'call' : 'put', expiry: Date.UTC(y, m - 1, d, 21) / 1000,
        oi: o.open_interest || 0, volume: o.volume || 0, iv: o.greeks?.mid_iv || o.greeks?.smv_vol || 0,
        bid: o.bid || 0, ask: o.ask || 0, last: o.last || 0,
      });
    }
  }
  if (!contracts.length) throw new Error('Tradier empty chain');
  const active = contracts.filter(c => c.oi || c.volume);
  const noIv = active.filter(c => !c.iv).length;
  const warning = noIv > active.length / 2 ? '. Warning: most contracts have no implied volatility, so gamma uses a flat 15%' : '';
  return { spot: quote.last, contracts, source: `Tradier, next ${dates.length} expiries${warning}` };
}

async function fetchTradierCandles(symbol: string) {
  // Look back a few days and keep the latest session, so weekends and holidays still show a chart.
  const start = new Date(Date.now() - 5 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const [quote, j] = await Promise.all([
    tradierQuote(symbol),
    tradier('/markets/timesales', { symbol, interval: '1min', start: `${start} 09:30`, session_filter: 'open' }),
  ]);
  const data = list<any>(j?.series?.data);
  if (!data.length) return null;
  const day = data[data.length - 1].time.slice(0, 10);
  const candles = data.filter(c => c.time.startsWith(day) && c.close != null)
    .map(c => ({ t: c.timestamp, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume || 0 }));
  return { candles, prevClose: quote.prevclose as number, spot: quote.last as number };
}

export async function fetchChain(symbol = 'SPY') {
  if (process.env.TRADIER_TOKEN) return fetchTradier(symbol);
  try { return await fetchCboe(symbol); }
  catch {
    try { return await fetchYahoo(symbol); }
    catch { throw new Error('The free CBOE and Yahoo feeds are refusing requests. Set TRADIER_TOKEN to use Tradier'); }
  }
}

export async function fetchCandles(symbol = 'SPY') {
  return process.env.TRADIER_TOKEN ? fetchTradierCandles(symbol) : fetchYahooCandles(symbol);
}

async function fetchYahooCandles(symbol: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1m&range=1d&includePrePost=false`;
  const j: any = await (await fetch(url, { headers: { 'User-Agent': UA }, next: { revalidate: 60 } })).json();
  const r = j?.chart?.result?.[0];
  if (!r) return null;
  const ts: number[] = r.timestamp || [];
  const q = r.indicators.quote[0];
  const candles = ts.map((t, i) => ({ t, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 }))
    .filter(c => c.c != null);
  return { candles, prevClose: r.meta.chartPreviousClose, spot: r.meta.regularMarketPrice };
}
export function ema(values: number[], period: number) {
  const k = 2 / (period + 1); let e = values[0];
  for (let i = 1; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return e;
}
export function vwap(candles: { h: number; l: number; c: number; v: number }[]) {
  let pv = 0, vol = 0;
  for (const c of candles) { const tp = (c.h + c.l + c.c) / 3; pv += tp * c.v; vol += c.v; }
  return vol ? pv / vol : null;
}
