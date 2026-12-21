// Gamma exposure engine. Educational model, standard sign convention:
// dealers assumed short calls / long puts, so call GEX positive, put GEX negative.
export type Contract = {
  strike: number; type: 'call' | 'put'; expiry: number; // epoch sec
  oi: number; volume: number; iv: number; bid: number; ask: number; last: number;
};
const R = 0.04;
export function normPdf(x: number) { return Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI); }
export function normCdf(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const p = normPdf(x) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}
export function bsGreeks(spot: number, strike: number, tYears: number, iv: number, type: 'call' | 'put') {
  if (tYears <= 0 || iv <= 0 || spot <= 0) return { gamma: 0, delta: type === 'call' ? (spot > strike ? 1 : 0) : (spot < strike ? -1 : 0) };
  const d1 = (Math.log(spot / strike) + (R + iv * iv / 2) * tYears) / (iv * Math.sqrt(tYears));
  const gamma = normPdf(d1) / (spot * iv * Math.sqrt(tYears));
  const delta = type === 'call' ? normCdf(d1) : normCdf(d1) - 1;
  return { gamma, delta };
}
export type StrikeRow = { strike: number; callGex: number; putGex: number; netGex: number; deltaAdjGex: number; callOi: number; putOi: number; callVol: number; putVol: number };
export function aggregate(contracts: Contract[], spot: number, nowSec: number): StrikeRow[] {
  const map = new Map<number, StrikeRow>();
  for (const c of contracts) {
    if (!c.oi && !c.volume) continue;
    const t = Math.max((c.expiry - nowSec) / (365.25 * 86400), 1 / (365.25 * 24)); // floor 1h
    const { gamma, delta } = bsGreeks(spot, c.strike, t, c.iv || 0.15, c.type);
    const sign = c.type === 'call' ? 1 : -1;
    const gex = sign * gamma * c.oi * 100 * spot * spot * 0.01; // $ per 1% move
    let row = map.get(c.strike);
    if (!row) { row = { strike: c.strike, callGex: 0, putGex: 0, netGex: 0, deltaAdjGex: 0, callOi: 0, putOi: 0, callVol: 0, putVol: 0 }; map.set(c.strike, row); }
    if (c.type === 'call') { row.callGex += gex; row.callOi += c.oi; row.callVol += c.volume; }
    else { row.putGex += gex; row.putOi += c.oi; row.putVol += c.volume; }
    row.netGex += gex;
    row.deltaAdjGex += gex * Math.abs(delta);
  }
  return [...map.values()].sort((a, b) => a.strike - b.strike);
}
export function gammaFlip(contracts: Contract[], spot: number, nowSec: number): number | null {
  const netAt = (s: number) => {
    let net = 0;
    for (const c of contracts) {
      if (!c.oi) continue;
      const t = Math.max((c.expiry - nowSec) / (365.25 * 86400), 1 / (365.25 * 24));
      const { gamma } = bsGreeks(s, c.strike, t, c.iv || 0.15, c.type);
      net += (c.type === 'call' ? 1 : -1) * gamma * c.oi * 100 * s * s * 0.01;
    }
    return net;
  };
  let prevS = spot * 0.85, prevV = netAt(prevS);
  for (let s = spot * 0.8525; s <= spot * 1.15; s += spot * 0.0025) {
    const v = netAt(s);
    if ((prevV < 0 && v >= 0) || (prevV > 0 && v <= 0)) {
      // bisect
      let lo = prevS, hi = s;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; (Math.sign(netAt(mid)) === Math.sign(prevV)) ? lo = mid : hi = mid; }
      const flip = (lo + hi) / 2;
      if (Math.abs(flip - spot) / spot < 0.12) return flip;
    }
    prevS = s; prevV = v;
  }
  return null;
}
export function summarize(rows: StrikeRow[], spot: number) {
  const netGex = rows.reduce((a, r) => a + r.netGex, 0);
  const near = rows.filter(r => Math.abs(r.strike - spot) / spot < 0.08);
  const pool = near.length ? near : rows;
  const callWall = pool.reduce((a, r) => r.callGex > (a?.callGex ?? -Infinity) ? r : a, null as StrikeRow | null);
  const putWall = pool.reduce((a, r) => r.putGex < (a?.putGex ?? Infinity) ? r : a, null as StrikeRow | null);
  const magnet = pool.reduce((a, r) => Math.abs(r.netGex) > Math.abs(a?.netGex ?? 0) ? r : a, null as StrikeRow | null);
  const daMagnet = pool.reduce((a, r) => Math.abs(r.deltaAdjGex) > Math.abs(a?.deltaAdjGex ?? 0) ? r : a, null as StrikeRow | null);
  return { netGex, regime: netGex >= 0 ? 'positive' : 'negative', callWall: callWall?.strike ?? null, putWall: putWall?.strike ?? null, magnet: magnet?.strike ?? null, magnetGex: magnet?.netGex ?? 0, deltaAdjMagnet: daMagnet?.strike ?? null };
}
export function flowApprox(contracts: Contract[], spot = 0) {
  let callPrem = 0, putPrem = 0;
  for (const c of contracts) {
    if (spot && Math.abs(c.strike - spot) / spot > 0.03) continue; // near the money only, deep ITM premium distorts share
    if (!c.volume) continue;
    // Volume share near the money. Premium weighting is unreliable on delayed
    // chains because stale bid/ask quotes distort call vs put premium badly.
    if (c.type === 'call') callPrem += c.volume; else putPrem += c.volume;
  }
  const total = callPrem + putPrem;
  return { callPremium: callPrem, putPremium: putPrem, callPct: total ? (callPrem / total) * 100 : 50 };
}
