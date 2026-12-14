-- Core schema: profiles, assets, wallets, ledger.
-- Rule: the browser may only READ money data. Balances will change only inside database functions.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  kyc_tier smallint not null default 1 check (kyc_tier between 1 and 3),
  kyc_status text not null default 'pending' check (kyc_status in ('pending', 'approved', 'rejected')),
  preferred_fiat text not null default 'USD' check (preferred_fiat in ('USD', 'EUR', 'GBP', 'BDT')),
  preferred_theme text not null default 'dark' check (preferred_theme in ('dark', 'light')),
  dashboard_layout text not null default 'overview',
  anti_phishing_code text,
  created_at timestamptz not null default now()
);

create table public.assets (
  id smallint generated always as identity primary key,
  symbol text not null unique,
  name text not null,
  icon_url text,
  decimals smallint not null default 8,
  networks jsonb not null default '[]',
  min_withdraw numeric(28,10) not null default 0,
  withdraw_fee numeric(28,10) not null default 0,
  is_active boolean not null default true
);

insert into public.assets (symbol, name) values
  ('USDT', 'Tether'), ('BTC', 'Bitcoin'), ('ETH', 'Ethereum'), ('BNB', 'BNB'), ('SOL', 'Solana'),
  ('XRP', 'XRP'), ('ADA', 'Cardano'), ('DOGE', 'Dogecoin'), ('AVAX', 'Avalanche'), ('LINK', 'Chainlink'), ('DOT', 'Polkadot');

create table public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  asset_id smallint not null references public.assets,
  wallet_type text not null default 'spot' check (wallet_type in ('spot', 'funding', 'earn')),
  available_balance numeric(28,10) not null default 0 check (available_balance >= 0),
  locked_balance numeric(28,10) not null default 0 check (locked_balance >= 0),
  deposit_address text,
  unique (user_id, asset_id, wallet_type)
);

-- Money history must survive: a wallet or user with ledger rows cannot be deleted.
create table public.ledger_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete restrict,
  wallet_id uuid not null references public.wallets on delete restrict,
  entry_type text not null check (entry_type in ('deposit', 'withdraw', 'trade', 'swap', 'stake', 'fee')),
  delta_available numeric(28,10) not null default 0,
  delta_locked numeric(28,10) not null default 0,
  balance_after numeric(28,10) not null,
  ref_id uuid,
  created_at timestamptz not null default now()
);
create index ledger_entries_user_time on public.ledger_entries (user_id, created_at desc);

create function public.block_ledger_change() returns trigger language plpgsql as $$
begin
  raise exception 'ledger_entries is append-only';
end $$;

create trigger ledger_append_only before update or delete on public.ledger_entries
  for each row execute function public.block_ledger_change();

-- Every new signup gets a profile and one empty spot wallet per active asset.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name) values (new.id, new.raw_user_meta_data ->> 'full_name');
  insert into public.wallets (user_id, asset_id) select new.id, id from public.assets where is_active;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Permissions: take everything away first, then give back only what is needed.
revoke all on public.profiles, public.assets, public.wallets, public.ledger_entries from anon, authenticated;
grant select on public.assets to anon, authenticated;
grant select on public.profiles, public.wallets, public.ledger_entries to authenticated;
-- A user cannot change their own role or KYC level.
grant update (full_name, preferred_fiat, preferred_theme, dashboard_layout, anti_phishing_code) on public.profiles to authenticated;

-- Row Level Security: each user sees only their own rows.
alter table public.profiles enable row level security;
alter table public.assets enable row level security;
alter table public.wallets enable row level security;
alter table public.ledger_entries enable row level security;

create policy "anyone reads assets" on public.assets for select using (true);
create policy "read own profile" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "update own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "read own wallets" on public.wallets for select to authenticated using ((select auth.uid()) = user_id);
create policy "read own ledger" on public.ledger_entries for select to authenticated using ((select auth.uid()) = user_id);
