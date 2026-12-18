# Nexa Exchange: Crypto Dashboard

Next.js 16 (App Router), TypeScript, Tailwind CSS 4 and Supabase. Test money only:
no real funds, withdrawals are simulated rows and every money movement is a
banker `security definer` RPC protected by RLS.

## Run locally

```bash
pnpm install
cp .env.example .env.local   # fill in Supabase URL + publishable key
pnpm run dev
```

`.env.local` needs `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for auth/wallets; public market pages work
without them. Apply `supabase/migrations/*.sql` in filename order in the Supabase
SQL editor (or `supabase db push` with the CLI) before testing accounts. No new
migration is needed for display preferences: `profiles.preferred_fiat` and
`profiles.dashboard_layout` are part of `0001`.

## Architecture

| Area | Location | Notes |
| --- | --- | --- |
| App routes | `src/app` | Landing, auth, dashboard, markets, trade, swap, wallets, analytics, earn, alerts, API handlers |
| Auth/session | `src/lib/supabase.ts`, `src/app/login` | Supabase SSR browser client; signup trigger creates profile + starter wallets |
| Market data | `src/lib/market-price.ts`, `src/lib/useMarkets.ts`, `src/app/api/markets` | Server fetches Binance first, CoinGecko fallback; 5s in-process snapshot + `fetch` cache; `X-Market-Price-Source` header shows provider. SQL `public.market_price` is unchanged so trading RPCs keep working. |
| Trading/ledger | `supabase/migrations/0003`–`0008` | Wallets track `available`/`locked`; ledger is append-only; balances and orders move only through RPCs |
| Security | `next.config.ts`, `src/proxy.ts`, `src/lib/rate-limit.ts` | CSP/HSTS/frame/referrer/content-type/permissions headers; best-effort in-memory fixed-window limits per edge instance |
| Display preferences | `src/components/DisplayProvider.tsx`, `DisplayControls.tsx`, `src/lib/markets.ts` | USD/EUR/GBP/BDT static display rates and four layout presets; stored in localStorage and, when signed in, in `profiles` |

### Display presets and currency

- **Compact**: icon rail, dense spacing — good for small laptops.
- **Comfortable**: full sidebar, default spacing.
- **Wide**: full sidebar, content max-width 1680px.
- **Focus**: icon rail, centered content max-width 1120px.

Currency changes convert displayed fiat values across the ribbon, market table,
order book, portfolio, watchlist, wallets, trade, analytics and the landing
calculator. Rates are illustrative static rates (not a live FX feed); crypto
quantities are never changed. On signed-in devices the selection is saved to
`profiles.preferred_fiat` / `profiles.dashboard_layout`; localStorage makes it
work before login. HSTS is emitted only when `NODE_ENV=production`.

### Rate limits

`src/proxy.ts` (Next 16 `proxy`, formerly `middleware`) applies fixed windows:
`POST /login` 10/min, market detail 60/min, sentiment 30/min,
`/api/market-price` 120/min, other `/api/*` 60/min, `/api/health` exempt.
429 responses include `Retry-After` and `X-RateLimit-*`. State is in memory, so
it is best-effort across Vercel edge instances; Supabase RLS remains the real
authorization boundary for money.

## Checks

```bash
pnpm exec tsc --noEmit
pnpm run lint
pnpm run build
```

Browser tests (Chromium required once: `pnpm exec playwright install chromium`):

```bash
pnpm run test:smoke        # pages, headers, rate limit, preferences; responsive checks
pnpm run test:responsive   # 375/768/1280/1440 px, nine routes, no horizontal scroll
# Opt-in authenticated money flows:
SMOKE_EMAIL=... SMOKE_PASSWORD=... pnpm run test:smoke
```

`playwright.config.ts` starts `next dev` on port 3100 unless `SMOKE_BASE_URL` is
set. Tests run serially because dev-mode CSS compilation is slow under parallel
workers; the wallet/order/swap test is skipped without credentials.

### RLS tests

See `supabase/tests/README.md`. In short, with a local Supabase database:

```bash
$env:DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
pnpm run test:rls
```

Fixtures create users, test cross-user isolation and append-only invariants and
**roll back**; run them on local or disposable databases only.

### Lighthouse

No Lighthouse score is committed because scores vary by machine and network.
To reproduce a local production audit:

```bash
pnpm run build
pnpm run start -- --port 3101
# In another shell, with Chrome installed:
npx lighthouse http://127.0.0.1:3101/ --only-categories=performance,accessibility,best-practices,seo \
  --chrome-flags="--headless" --output=json --output-path=./lighthouse-report.json
```

In this environment the Playwright Chromium build is installed but no standalone
Lighthouse/Chrome CLI was available, so the audit was documented rather than
fabricated. The production build completed and all browser smoke/responsive
checks passed on the four requested widths.
