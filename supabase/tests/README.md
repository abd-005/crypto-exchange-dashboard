# RLS fixtures

Each `*_rls.sql` file creates two test users, exercises policies and banker functions,
prints a notice on success, and **rolls its transaction back**. They are safe to run
against a local Supabase database or a disposable branch database, never production.

| File | Covers |
| --- | --- |
| `0001_core_rls.sql` | 0001 profiles/assets/wallets/ledger; display preference columns, privilege checks, append-only ledger |
| `0007_wallets_complete_rls.sql` | 0003/0007 transfers, withdrawals, ledger balance invariants |
| `0008_earn_staking_rls.sql` | 0008 staking pools, stakes, rewards and ledger math |
| `0009_alerts_realtime_rls.sql` | 0009 price alerts, notifications and realtime visibility |

## Run all fixtures

```bash
# Supabase local: psql is included with the CLI; use the direct DB URL (not the transaction pooler).
export DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
npm run test:rls          # or: node supabase/tests/run.mjs
```

The runner stops at the first failure. On Windows PowerShell, set the variable with
`$env:DATABASE_URL = '...'` before running the same command.

## Run one fixture

Paste a file into the Supabase SQL editor and execute it as `postgres`, or:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/0007_wallets_complete_rls.sql
```

All fixtures use `set local role authenticated` / `anon` with matching JWT claim
settings, so they test what a real browser session can read and write. Apply
migrations `0001`–`0009` in order first. No migration is added by these tests.
