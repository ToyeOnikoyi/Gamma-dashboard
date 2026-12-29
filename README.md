# Gamma Dashboard

Educational SPY/QQQ gamma exposure dashboard: regime, magnet node, call and put walls,
gamma flip, delta-adjusted gamma, volume-based flow approximation, 1 minute EMA9/EMA20/VWAP,
and a setup checklist. Paper trading and learning only, not financial advice.

Data: Tradier when `TRADIER_TOKEN` is set (production token from a Tradier Brokerage account,
personal use only). Without it, CBOE delayed quotes, then Yahoo Finance, which often refuse
requests. Open interest updates once daily. Flow is an approximation.

Run: npm install && npm run dev

Put `TRADIER_TOKEN=...` in `.env.local` (never commit it), or in the Vercel project's environment
variables. Needs Node 20.9 or later.
