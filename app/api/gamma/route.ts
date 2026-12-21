import { NextResponse } from 'next/server';
import { fetchChain, fetchCandles, ema, vwap } from '@/lib/data';
import { aggregate, summarize, gammaFlip, flowApprox } from '@/lib/gamma';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const symbol = (new URL(req.url).searchParams.get('symbol') || 'SPY').toUpperCase().replace(/[^A-Z]/g, '') || 'SPY';
  try {
    const [{ spot, contracts, source }, candleData] = await Promise.all([
      fetchChain(symbol),
      fetchCandles(symbol).catch(() => null),
    ]);
    const now = Math.floor(Date.now() / 1000);
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    const todayEnd = dayStart.getTime() / 1000 + 86400;
    const weekEnd = now + 7 * 86400;
    const buckets = {
      zeroDte: contracts.filter(c => c.expiry <= todayEnd),
      week: contracts.filter(c => c.expiry <= weekEnd),
      all: contracts,
    };
    const views: Record<string, any> = {};
    for (const [name, cs] of Object.entries(buckets)) {
      const rows = aggregate(cs, spot, now).filter(r => Math.abs(r.strike - spot) / spot < 0.06);
      views[name] = { rows, summary: summarize(rows, spot), flip: gammaFlip(cs, spot, now), flow: flowApprox(cs, spot), contracts: cs.length };
    }
    let intraday = null;
    if (candleData?.candles?.length) {
      const closes = candleData.candles.map(c => c.c);
      intraday = {
        ema9: ema(closes, 9), ema20: ema(closes, 20), vwap: vwap(candleData.candles),
        prevClose: candleData.prevClose, candles: candleData.candles.slice(-120),
        dayHigh: Math.max(...candleData.candles.map(c => c.h)), dayLow: Math.min(...candleData.candles.map(c => c.l)),
      };
    }
    const s = views.zeroDte.contracts > 20 ? views.zeroDte.summary : views.week.summary;
    const flow = views.week.flow;
    const bias = `${s.regime === 'positive' ? 'Positive' : 'Negative'} gamma. Magnet ${s.magnet}. Call wall ${s.callWall}, put wall ${s.putWall}. Flow ${flow.callPct.toFixed(0)}% calls by near money volume. ${s.regime === 'positive' ? 'Expect grind and rejection at walls, fade extremes toward the magnet.' : 'Expect fast trendy moves, do not fade a break.'} ${flow.callPct >= 60 ? 'Look for calls only on a 1 minute EMA9 retest that holds.' : flow.callPct <= 40 ? 'Look for puts only on a 1 minute EMA9 rejection or failed retest.' : 'Flow is mixed, no clean bias until gamma, flow and EMA9 agree.'}`;
    return NextResponse.json({ symbol, spot, source, asOf: new Date().toISOString(), views, intraday, bias });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Data unavailable' }, { status: 502 });
  }
}
