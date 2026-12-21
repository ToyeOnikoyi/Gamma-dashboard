# Gamma Dashboard

Educational SPY/QQQ gamma exposure dashboard: regime, magnet node, call and put walls,
gamma flip, delta-adjusted gamma, volume-based flow approximation, 1 minute EMA9/EMA20/VWAP,
and a setup checklist. Paper trading and learning only, not financial advice.

Data: CBOE delayed quotes first, Yahoo Finance options chain fallback (greeks computed
with Black-Scholes). Open interest updates once daily. Flow is an approximation.

Run: npm install && npm run dev
