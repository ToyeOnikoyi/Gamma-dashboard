'use client';
import { useEffect, useState, useCallback } from 'react';

const fmt$ = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${(v / 1e3).toFixed(0)}K`);
const card: React.CSSProperties = { background: '#111820', border: '1px solid #1f2a36', borderRadius: 12, padding: 16 };
const label: React.CSSProperties = { fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase', color: '#7d8b99' };

export default function Page() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState<'zeroDte' | 'week' | 'all'>('zeroDte');
  const [symbol, setSymbol] = useState('SPY');
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/gamma?symbol=${symbol}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Failed');
      setData(j); setErr('');
    } catch (e: any) { setErr(e.message); }
  }, [symbol]);
  useEffect(() => { load(); const id = setInterval(load, 60000); return () => clearInterval(id); }, [load]);

  const v = data?.views?.[view] || data?.views?.week;
  const s = v?.summary;
  const rows = (v?.rows || []).filter((r: any) => Math.abs(r.strike - data.spot) / data.spot < 0.035);
  const maxAbs = Math.max(...rows.map((r: any) => Math.abs(r.netGex)), 1);
  const intra = data?.intraday;
  const closes = intra?.candles?.map((c: any) => c.c) || [];
  const lo = Math.min(...closes, intra?.vwap || Infinity), hi = Math.max(...closes, intra?.vwap || -Infinity);
  const pts = closes.map((c: number, i: number) => `${(i / Math.max(closes.length - 1, 1)) * 100},${36 - ((c - lo) / (hi - lo || 1)) * 32}`).join(' ');

  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: 20 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 26 }}>Gamma Dashboard</h1>
          <div style={{ color: '#7d8b99', fontSize: 13 }}>Regime, magnet, walls, flip, flow, EMA9 trigger. Paper trading and learning only.</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {['SPY', 'QQQ'].map(sym => (
            <button key={sym} onClick={() => setSymbol(sym)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #1f2a36', background: symbol === sym ? '#1d6f4a' : '#111820', color: '#fff', cursor: 'pointer' }}>{sym}</button>
          ))}
          <button onClick={load} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #1f2a36', background: '#111820', color: '#fff', cursor: 'pointer' }}>Refresh</button>
        </div>
      </header>

      {err && <div style={{ ...card, marginTop: 16, borderColor: '#7a2d2d' }}>Data error: {err}. Try refresh in a minute.</div>}
      {!data && !err && <div style={{ marginTop: 24, color: '#7d8b99' }}>Loading chain and computing gamma...</div>}

      {data && s && (
        <>
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12, marginTop: 16 }}>
            <div style={card}><div style={label}>{data.symbol} spot</div><div style={{ fontSize: 28, fontWeight: 700 }}>{data.spot.toFixed(2)}</div><div style={{ fontSize: 12, color: '#7d8b99' }}>Prev close {intra?.prevClose?.toFixed(2)}</div></div>
            <div style={card}><div style={label}>Gamma regime</div><div style={{ fontSize: 22, fontWeight: 700, color: s.regime === 'positive' ? '#3fb68b' : '#e5534b' }}>{s.regime.toUpperCase()}</div><div style={{ fontSize: 12, color: '#7d8b99' }}>Net GEX {fmt$(s.netGex)} per 1%</div></div>
            <div style={card}><div style={label}>Magnet node</div><div style={{ fontSize: 28, fontWeight: 700, color: '#e3b341' }}>{s.magnet}</div><div style={{ fontSize: 12, color: '#7d8b99' }}>Delta adj magnet {s.deltaAdjMagnet}</div></div>
            <div style={card}><div style={label}>Call wall / Put wall</div><div style={{ fontSize: 22, fontWeight: 700 }}>{s.callWall} / {s.putWall}</div><div style={{ fontSize: 12, color: '#7d8b99' }}>Gamma flip {v.flip ? v.flip.toFixed(2) : 'none nearby'}</div></div>
            <div style={card}><div style={label}>Flow by volume</div><div style={{ fontSize: 22, fontWeight: 700, color: v.flow.callPct >= 50 ? '#3fb68b' : '#e5534b' }}>{v.flow.callPct.toFixed(0)}% calls</div><div style={{ fontSize: 12, color: '#7d8b99' }}>Volume based approximation</div></div>
            {intra && <div style={card}><div style={label}>1 min EMA9 / EMA20 / VWAP</div><div style={{ fontSize: 17, fontWeight: 700 }}>{intra.ema9.toFixed(2)} / {intra.ema20.toFixed(2)} / {intra.vwap?.toFixed(2)}</div><div style={{ fontSize: 12, color: data.spot >= intra.ema9 ? '#3fb68b' : '#e5534b' }}>Price {data.spot >= intra.ema9 ? 'above' : 'below'} EMA9, {data.spot >= intra.vwap ? 'above' : 'below'} VWAP</div></div>}
          </section>

          <section style={{ ...card, marginTop: 12, borderColor: '#2c4a3a' }}>
            <div style={label}>Bias sentence</div>
            <div style={{ fontSize: 17, marginTop: 6, lineHeight: 1.5 }}>{data.bias}</div>
            <div style={{ fontSize: 12, color: '#7d8b99', marginTop: 8 }}>Source: {data.source}. Updated {new Date(data.asOf).toLocaleTimeString()}. Auto refresh every 60 seconds.</div>
          </section>

          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            {([['zeroDte', '0DTE'], ['week', 'This week'], ['all', 'All loaded expiries']] as const).map(([k, t]) => (
              <button key={k} onClick={() => setView(k)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #1f2a36', background: view === k ? '#1f6feb' : '#111820', color: '#fff', cursor: 'pointer' }}>{t}</button>
            ))}
          </div>

          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 12, marginTop: 12 }}>
            <div style={card}>
              <div style={label}>Net GEX by strike</div>
              <div style={{ marginTop: 10 }}>
                {[...rows].reverse().map((r: any) => (
                  <div key={r.strike} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '2px 0', background: Math.abs(r.strike - data.spot) < 0.51 ? '#1a2634' : 'transparent' }}>
                    <span style={{ width: 44, textAlign: 'right', fontWeight: r.strike === s.magnet ? 700 : 400, color: r.strike === s.magnet ? '#e3b341' : '#e6edf3' }}>{r.strike}</span>
                    <div style={{ flex: 1, height: 12, position: 'relative', background: '#0b0f14', borderRadius: 3 }}>
                      <div style={{ position: 'absolute', left: r.netGex >= 0 ? '50%' : `${50 - (Math.abs(r.netGex) / maxAbs) * 50}%`, width: `${(Math.abs(r.netGex) / maxAbs) * 50}%`, height: '100%', background: r.netGex >= 0 ? '#3fb68b' : '#e5534b', borderRadius: 3 }} />
                    </div>
                    <span style={{ width: 64, color: '#7d8b99' }}>{fmt$(r.netGex)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              {intra && (
                <div style={{ ...card, marginBottom: 12 }}>
                  <div style={label}>Intraday 1 minute closes</div>
                  <svg viewBox="0 0 100 40" style={{ width: '100%', height: 110, marginTop: 8 }} preserveAspectRatio="none">
                    <polyline points={pts} fill="none" stroke="#58a6ff" strokeWidth="0.7" />
                  </svg>
                  <div style={{ fontSize: 12, color: '#7d8b99' }}>Day range {intra.dayLow.toFixed(2)} to {intra.dayHigh.toFixed(2)}</div>
                </div>
              )}
              <div style={card}>
                <div style={label}>Setup checklist</div>
                <ol style={{ margin: '10px 0 0', paddingLeft: 18, lineHeight: 1.75, fontSize: 14 }}>
                  <li>Regime: positive means grind and fade walls, negative means trend, do not fade.</li>
                  <li>Magnet: is price being pulled to {s.magnet}, or rejecting it?</li>
                  <li>Flow: one sided and agreeing with gamma? Now {v.flow.callPct.toFixed(0)}% calls.</li>
                  <li>Trigger: wait for 1 minute EMA9 retest hold for calls, or rejection and failed retest for puts.</li>
                  <li>Starter size first, add only at planned EMA20. Invalidation defined before entry.</li>
                  <li>Trim fast, most at plus 15 to 30 percent. Runner is the bonus, not the plan.</li>
                  <li>No agreement between gamma, flow and EMA9 means no trade.</li>
                </ol>
              </div>
            </div>
          </section>
        </>
      )}
      <footer style={{ color: '#7d8b99', fontSize: 12, marginTop: 20, lineHeight: 1.6 }}>
        Educational tool only, not financial advice. Data is delayed, open interest updates once a day, dealer positioning is a model assumption, and flow here is a volume based approximation. 0DTE options can go to zero the same day. Paper trade first.
      </footer>
    </main>
  );
}
