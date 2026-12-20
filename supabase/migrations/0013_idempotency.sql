-- 0013_idempotency.sql
-- Idempotency keys for money RPCs. Prevents double-apply on client retries.
-- Table is user-scoped; RPCs store/return the first result for a duplicate key.
-- Concurrency: transaction-level advisory lock per (user, rpc, key) + unique row.
-- Existing call signatures remain valid (p_idem defaults to null = no idempotency).

create table if not exists public.idempotency_keys (
  user_id uuid not null references auth.users on delete cascade,
  rpc_name text not null,
  idem_key text not null check (length(btrim(idem_key)) between 1 and 128),
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, rpc_name, idem_key)
);
create index if not exists idempotency_keys_user_time on public.idempotency_keys (user_id, created_at desc);

revoke all on public.idempotency_keys from anon, authenticated;
grant select on public.idempotency_keys to authenticated;
alter table public.idempotency_keys enable row level security;
create policy "read own idempotency keys" on public.idempotency_keys
  for select to authenticated using ((select auth.uid()) = user_id);

-- Internal helpers (not callable by clients). SECURITY DEFINER so money RPCs can
-- read/write the table regardless of RLS; the RPCs themselves enforce auth.
create or replace function public._idem_lock(p_user uuid, p_rpc text, p_key text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_rpc is null or p_key is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_rpc || ':' || p_key, 0));
end $$;

create or replace function public._idem_get(p_user uuid, p_rpc text, p_key text)
returns jsonb
language sql security definer set search_path = '' as $$
  select response from public.idempotency_keys
  where user_id = p_user and rpc_name = p_rpc and idem_key = p_key;
$$;

create or replace function public._idem_store(p_user uuid, p_rpc text, p_key text, p_response jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_rpc is null or p_key is null then return; end if;
  insert into public.idempotency_keys (user_id, rpc_name, idem_key, response)
  values (p_user, p_rpc, p_key, coalesce(p_response, 'null'::jsonb))
  on conflict (user_id, rpc_name, idem_key) do nothing;
end $$;

revoke execute on function public._idem_lock(uuid, text, text) from public, anon, authenticated;
revoke execute on function public._idem_get(uuid, text, text) from public, anon, authenticated;
revoke execute on function public._idem_store(uuid, text, text, jsonb) from public, anon, authenticated;

-- =========================
-- claim_faucet
-- =========================
drop function if exists public.claim_faucet();
create or replace function public.claim_faucet(p_idem text default null)
returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_amount constant numeric := 1000;
  v_wallet uuid;
  v_balance numeric;
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_key is not null then
    perform public._idem_lock(v_user, 'claim_faucet', v_key);
    v_cached := public._idem_get(v_user, 'claim_faucet', v_key);
    if v_cached is not null then return (v_cached #>> '{}')::numeric; end if;
  end if;

  select w.id into v_wallet
  from public.wallets w join public.assets a on a.id = w.asset_id
  where w.user_id = v_user and a.symbol = 'USDT' and w.wallet_type = 'spot'
  for update of w;
  if v_wallet is null then raise exception 'wallet not found'; end if;
  if exists (
    select 1 from public.ledger_entries
    where wallet_id = v_wallet and entry_type = 'deposit'
      and created_at > now() - interval '24 hours'
  ) then
    raise exception 'faucet already claimed in the last 24 hours';
  end if;

  update public.wallets set available_balance = available_balance + v_amount
  where id = v_wallet
  returning available_balance into v_balance;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after)
  values (v_user, v_wallet, 'deposit', v_amount, v_balance);

  if v_key is not null then
    perform public._idem_store(v_user, 'claim_faucet', v_key, to_jsonb(v_balance));
  end if;
  return v_balance;
end $$;
revoke execute on function public.claim_faucet(text) from public, anon;
grant execute on function public.claim_faucet(text) to authenticated;

-- =========================
-- swap_assets
-- =========================
drop function if exists public.swap_assets(text, text, numeric);
create or replace function public.swap_assets(p_from text, p_to text, p_amount numeric, p_idem text default null)
returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_fee constant numeric := 0.001;
  v_amount numeric := trunc(p_amount, 10);
  v_from uuid; v_to uuid; v_from_price numeric; v_out numeric;
  v_from_balance numeric; v_to_balance numeric;
  v_ref uuid := gen_random_uuid();
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_key is not null then
    perform public._idem_lock(v_user, 'swap_assets', v_key);
    v_cached := public._idem_get(v_user, 'swap_assets', v_key);
    if v_cached is not null then return (v_cached #>> '{}')::numeric; end if;
  end if;
  if v_amount is null or v_amount in ('NaN', 'Infinity', '-Infinity') or v_amount <= 0 then
    raise exception 'enter an amount above zero';
  end if;
  if p_from = p_to then raise exception 'choose two different coins'; end if;

  select w.id into v_from from public.wallets w join public.assets a on a.id = w.asset_id
    where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = p_from and a.is_active;
  select w.id into v_to from public.wallets w join public.assets a on a.id = w.asset_id
    where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = p_to and a.is_active;
  if v_from is null or v_to is null then raise exception 'wallet not found'; end if;

  v_from_price := public.market_price(p_from);
  if v_amount * v_from_price < 1 then raise exception 'minimum swap is 1 USDT'; end if;
  v_out := trunc(v_amount * v_from_price / public.market_price(p_to) * (1 - v_fee), 10);

  perform 1 from public.wallets where id in (v_from, v_to) order by id for update;

  update public.wallets set available_balance = available_balance - v_amount
    where id = v_from and available_balance >= v_amount returning available_balance into v_from_balance;
  if not found then raise exception 'not enough balance'; end if;

  update public.wallets set available_balance = available_balance + v_out
    where id = v_to returning available_balance into v_to_balance;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values (v_user, v_from, 'swap', -v_amount, v_from_balance, v_ref),
         (v_user, v_to, 'swap', v_out, v_to_balance, v_ref);

  if v_key is not null then
    perform public._idem_store(v_user, 'swap_assets', v_key, to_jsonb(v_out));
  end if;
  return v_out;
end $$;
revoke execute on function public.swap_assets(text, text, numeric, text) from public, anon;
grant execute on function public.swap_assets(text, text, numeric, text) to authenticated;

-- =========================
-- place_order (keeps existing signature as overload via defaulted p_idem)
-- =========================
drop function if exists public.place_order(text, text, text, numeric, numeric, numeric);
create or replace function public.place_order(
  p_symbol text,
  p_side text,
  p_type text,
  p_qty numeric,
  p_limit_price numeric default null,
  p_stop_price numeric default null,
  p_idem text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_qty numeric := trunc(p_qty, 10);
  v_limit numeric := trunc(p_limit_price, 10);
  v_stop numeric := trunc(p_stop_price, 10);
  v_usdt uuid; v_base uuid; v_funding uuid;
  v_price numeric; v_lock numeric; v_fill numeric; v_bal numeric;
  v_trig boolean := false;
  v_id uuid := gen_random_uuid();
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_key is not null then
    perform public._idem_lock(v_user, 'place_order', v_key);
    v_cached := public._idem_get(v_user, 'place_order', v_key);
    if v_cached is not null then return (v_cached #>> '{}')::uuid; end if;
  end if;
  if coalesce(p_side, '') not in ('buy', 'sell') then raise exception 'side must be buy or sell'; end if;
  if coalesce(p_type, '') not in ('market', 'limit', 'stop_limit') then raise exception 'unknown order type'; end if;
  if p_symbol is null or p_symbol = 'USDT' then raise exception 'choose a coin to trade against USDT'; end if;
  if v_qty is null or v_qty in ('NaN', 'Infinity', '-Infinity') or v_qty <= 0 then raise exception 'enter a quantity above zero'; end if;
  if p_type = 'market' then v_limit := null; v_stop := null;
  elsif p_type = 'limit' then v_stop := null; end if;
  if p_type <> 'market' and (v_limit is null or v_limit in ('NaN', 'Infinity', '-Infinity') or v_limit <= 0) then
    raise exception 'enter a limit price above zero';
  end if;
  if p_type = 'stop_limit' and (v_stop is null or v_stop in ('NaN', 'Infinity', '-Infinity') or v_stop <= 0) then
    raise exception 'enter a stop price above zero';
  end if;

  v_usdt := public._wallet(v_user, 'USDT');
  v_base := public._wallet(v_user, p_symbol);
  if (select count(*) from public.orders where user_id = v_user and status = 'open') >= 10 then
    raise exception 'too many open orders (max 10)';
  end if;
  v_price := public.market_price(p_symbol);
  if v_qty * coalesce(v_limit, v_price) < 1 then raise exception 'minimum order is 1 USDT'; end if;

  if p_side = 'buy' then v_funding := v_usdt; v_lock := trunc(v_qty * coalesce(v_limit, v_price), 10);
  else v_funding := v_base; v_lock := v_qty; end if;

  perform 1 from public.wallets where id in (v_usdt, v_base) order by id for update;
  update public.wallets set available_balance = available_balance - v_lock, locked_balance = locked_balance + v_lock
    where id = v_funding and available_balance >= v_lock returning available_balance into v_bal;
  if not found then raise exception 'not enough balance'; end if;

  if p_type = 'market' then
    v_fill := v_price;
  else
    if p_type = 'stop_limit' then
      v_trig := (p_side = 'buy' and v_price >= v_stop) or (p_side = 'sell' and v_price <= v_stop);
    end if;
    if p_type = 'limit' or v_trig then
      if (p_side = 'buy' and v_price <= v_limit) or (p_side = 'sell' and v_price >= v_limit) then v_fill := v_price; end if;
    end if;
  end if;

  insert into public.orders (id, user_id, symbol, side, order_type, qty, limit_price, stop_price, triggered, locked)
    values (v_id, v_user, p_symbol, p_side, p_type, v_qty, v_limit, v_stop, v_trig, v_lock);

  if v_fill is not null then
    perform public._fill_order(v_id, v_fill, false);
  else
    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
      values (v_user, v_funding, 'trade', -v_lock, v_lock, v_bal, v_id);
  end if;

  if v_key is not null then
    perform public._idem_store(v_user, 'place_order', v_key, to_jsonb(v_id));
  end if;
  return v_id;
end $$;
revoke execute on function public.place_order(text, text, text, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.place_order(text, text, text, numeric, numeric, numeric, text) to authenticated;

-- =========================
-- cancel_order
-- =========================
drop function if exists public.cancel_order(uuid);
create or replace function public.cancel_order(p_id uuid, p_idem text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  o public.orders;
  v_usdt uuid; v_base uuid; v_funding uuid; v_bal numeric;
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_key is not null then
    perform public._idem_lock(v_user, 'cancel_order', v_key);
    v_cached := public._idem_get(v_user, 'cancel_order', v_key);
    if v_cached is not null then return; end if;
  end if;

  select * into o from public.orders where id = p_id and user_id = v_user and status = 'open' for update;
  if not found then raise exception 'order not found or already closed'; end if;
  v_usdt := public._wallet(v_user, 'USDT');
  v_base := public._wallet(v_user, o.symbol);
  v_funding := case when o.side = 'buy' then v_usdt else v_base end;
  perform 1 from public.wallets where id in (v_usdt, v_base) order by id for update;
  update public.wallets set available_balance = available_balance + o.locked, locked_balance = locked_balance - o.locked
    where id = v_funding returning available_balance into v_bal;
  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
    values (v_user, v_funding, 'trade', o.locked, -o.locked, v_bal, o.id);
  update public.orders set status = 'cancelled', locked = 0, closed_at = now() where id = o.id;

  if v_key is not null then
    perform public._idem_store(v_user, 'cancel_order', v_key, jsonb_build_object('status','ok','order_id',o.id));
  end if;
end $$;
revoke execute on function public.cancel_order(uuid, text) from public, anon;
grant execute on function public.cancel_order(uuid, text) to authenticated;

-- =========================
-- transfer_funds
-- =========================
drop function if exists public.transfer_funds(text, text, numeric);
create or replace function public.transfer_funds(p_recipient_email text, p_symbol text, p_amount numeric, p_idem text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_recipient uuid;
  v_amount numeric := trunc(p_amount, 10);
  v_sender_wallet uuid;
  v_recipient_wallet uuid;
  v_sender_balance numeric;
  v_recipient_balance numeric;
  v_ref uuid := gen_random_uuid();
  v_symbol text := upper(trim(p_symbol));
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
  v_result jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_key is not null then
    perform public._idem_lock(v_user, 'transfer_funds', v_key);
    v_cached := public._idem_get(v_user, 'transfer_funds', v_key);
    if v_cached is not null then return v_cached; end if;
  end if;
  if p_recipient_email is null or trim(p_recipient_email) = '' then raise exception 'recipient email is required'; end if;
  if v_amount is null or v_amount in ('NaN', 'Infinity', '-Infinity') or v_amount <= 0 then
    raise exception 'enter an amount above zero';
  end if;

  select u.id into v_recipient
  from auth.users u
  where lower(u.email) = lower(trim(p_recipient_email));
  if v_recipient is null then raise exception 'recipient not found'; end if;
  if v_recipient = v_user then raise exception 'cannot transfer to yourself'; end if;

  select w.id into v_sender_wallet
  from public.wallets w join public.assets a on a.id = w.asset_id
  where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = v_symbol and a.is_active;
  select w.id into v_recipient_wallet
  from public.wallets w join public.assets a on a.id = w.asset_id
  where w.user_id = v_recipient and w.wallet_type = 'spot' and a.symbol = v_symbol and a.is_active;
  if v_sender_wallet is null then raise exception 'wallet not found'; end if;
  if v_recipient_wallet is null then raise exception 'recipient wallet not found'; end if;

  perform 1 from public.wallets where id in (v_sender_wallet, v_recipient_wallet) order by id for update;

  update public.wallets
  set available_balance = available_balance - v_amount
  where id = v_sender_wallet and available_balance >= v_amount
  returning available_balance into v_sender_balance;
  if not found then raise exception 'not enough balance'; end if;

  update public.wallets
  set available_balance = available_balance + v_amount
  where id = v_recipient_wallet
  returning available_balance into v_recipient_balance;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values
    (v_user, v_sender_wallet, 'transfer', -v_amount, v_sender_balance, v_ref),
    (v_recipient, v_recipient_wallet, 'transfer', v_amount, v_recipient_balance, v_ref);

  v_result := jsonb_build_object(
    'status', 'ok',
    'ref_id', v_ref,
    'symbol', v_symbol,
    'amount', v_amount,
    'sender_balance', v_sender_balance
  );
  if v_key is not null then
    perform public._idem_store(v_user, 'transfer_funds', v_key, v_result);
  end if;
  return v_result;
end $$;
revoke execute on function public.transfer_funds(text, text, numeric, text) from public, anon;
grant execute on function public.transfer_funds(text, text, numeric, text) to authenticated;

-- =========================
-- request_withdrawal (keeps Block E AAL2 guard + audit)
-- =========================
drop function if exists public.request_withdrawal(text, numeric, text);
create or replace function public.request_withdrawal(p_symbol text, p_amount numeric, p_address text, p_idem text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_symbol text := upper(trim(p_symbol));
  v_amount numeric := trunc(p_amount, 10);
  v_wallet uuid;
  v_asset_id smallint;
  v_min numeric;
  v_fee numeric;
  v_balance numeric;
  v_ref uuid := gen_random_uuid();
  v_request_id uuid := gen_random_uuid();
  v_address text := trim(coalesce(p_address, ''));
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
  v_result jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  perform public._security_assert_aal2(v_user);
  if v_key is not null then
    perform public._idem_lock(v_user, 'request_withdrawal', v_key);
    v_cached := public._idem_get(v_user, 'request_withdrawal', v_key);
    if v_cached is not null then return v_cached; end if;
  end if;
  if v_amount is null or v_amount in ('NaN', 'Infinity', '-Infinity') or v_amount <= 0 then
    raise exception 'enter an amount above zero';
  end if;
  if v_address = '' then raise exception 'withdrawal address is required'; end if;

  select w.id, a.id, a.min_withdraw, a.withdraw_fee
  into v_wallet, v_asset_id, v_min, v_fee
  from public.wallets w join public.assets a on a.id = w.asset_id
  where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = v_symbol and a.is_active;
  if v_wallet is null then raise exception 'wallet not found'; end if;
  if v_amount < coalesce(v_min, 0) then raise exception 'amount is below minimum withdrawal'; end if;
  if v_amount <= coalesce(v_fee, 0) then raise exception 'amount must be greater than withdrawal fee'; end if;

  perform 1 from public.wallets where id = v_wallet for update;

  update public.wallets
  set available_balance = available_balance - v_amount,
      locked_balance = locked_balance + v_amount
  where id = v_wallet and available_balance >= v_amount
  returning available_balance into v_balance;
  if not found then raise exception 'not enough balance'; end if;

  insert into public.deposit_withdrawals (id, user_id, asset_id, kind, status, amount, address, network, tx_ref)
  values (v_request_id, v_user, v_asset_id, 'withdrawal', 'pending', v_amount, v_address, 'sandbox', v_ref::text);

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
  values (v_user, v_wallet, 'withdraw', -v_amount, v_amount, v_balance, v_ref);

  perform public._audit(v_user, v_user, 'withdrawal.requested', 'deposit_withdrawal', v_request_id,
    jsonb_build_object('symbol', v_symbol, 'amount', v_amount::text, 'address', v_address));

  v_result := jsonb_build_object(
    'status', 'pending',
    'request_id', v_request_id,
    'symbol', v_symbol,
    'amount', v_amount,
    'fee', v_fee,
    'available_balance', v_balance
  );
  if v_key is not null then
    perform public._idem_store(v_user, 'request_withdrawal', v_key, v_result);
  end if;
  return v_result;
end $$;
revoke execute on function public.request_withdrawal(text, numeric, text, text) from public, anon;
grant execute on function public.request_withdrawal(text, numeric, text, text) to authenticated;

-- =========================
-- stake
-- =========================
drop function if exists public.stake(uuid, numeric);
create or replace function public.stake(p_pool_id uuid, p_amount numeric, p_idem text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_amount numeric := trunc(p_amount, 10);
  v_pool record;
  v_wallet uuid;
  v_balance numeric;
  v_stake_id uuid := gen_random_uuid();
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_key is not null then
    perform public._idem_lock(v_user, 'stake', v_key);
    v_cached := public._idem_get(v_user, 'stake', v_key);
    if v_cached is not null then return (v_cached #>> '{}')::uuid; end if;
  end if;
  if v_amount is null or v_amount in ('NaN', 'Infinity', '-Infinity') or v_amount <= 0 then
    raise exception 'enter an amount above zero';
  end if;

  select p.id, p.asset_id, p.min_stake, a.symbol
    into v_pool
    from public.staking_pools p join public.assets a on a.id = p.asset_id
    where p.id = p_pool_id and p.is_active and a.is_active;
  if not found then raise exception 'staking pool not found'; end if;
  if v_amount < v_pool.min_stake then raise exception 'amount is below minimum stake'; end if;

  select w.id into v_wallet
    from public.wallets w
    where w.user_id = v_user and w.asset_id = v_pool.asset_id and w.wallet_type = 'spot'
    for update;
  if v_wallet is null then raise exception 'wallet not found'; end if;

  update public.wallets
    set available_balance = available_balance - v_amount,
        locked_balance = locked_balance + v_amount
    where id = v_wallet and available_balance >= v_amount
    returning available_balance into v_balance;
  if not found then raise exception 'not enough balance'; end if;

  insert into public.user_stakes (id, user_id, pool_id, principal, last_reward_at)
  values (v_stake_id, v_user, p_pool_id, v_amount, now());

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
  values (v_user, v_wallet, 'stake', -v_amount, v_amount, v_balance, v_stake_id);

  if v_key is not null then
    perform public._idem_store(v_user, 'stake', v_key, to_jsonb(v_stake_id));
  end if;
  return v_stake_id;
end $$;
revoke execute on function public.stake(uuid, numeric, text) from public, anon;
grant execute on function public.stake(uuid, numeric, text) to authenticated;

-- =========================
-- claim_reward
-- =========================
drop function if exists public.claim_reward(uuid);
create or replace function public.claim_reward(p_stake_id uuid, p_idem text default null)
returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_stake record;
  v_reward numeric;
  v_wallet uuid;
  v_balance numeric;
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_key is not null then
    perform public._idem_lock(v_user, 'claim_reward', v_key);
    v_cached := public._idem_get(v_user, 'claim_reward', v_key);
    if v_cached is not null then return (v_cached #>> '{}')::numeric; end if;
  end if;

  select s.id, s.user_id, s.pool_id, s.principal, s.last_reward_at, s.status, p.apy, p.asset_id
    into v_stake
    from public.user_stakes s join public.staking_pools p on p.id = s.pool_id
    where s.id = p_stake_id and s.user_id = v_user
    for update of s;
  if not found then raise exception 'stake not found'; end if;
  if v_stake.status <> 'active' then raise exception 'stake is not active'; end if;

  v_reward := public._pending_stake_reward(v_stake.principal, v_stake.apy, v_stake.last_reward_at, now());
  if v_reward <= 0 then raise exception 'no reward to claim yet'; end if;

  select w.id into v_wallet
    from public.wallets w
    where w.user_id = v_user and w.asset_id = v_stake.asset_id and w.wallet_type = 'spot'
    for update;
  if v_wallet is null then raise exception 'wallet not found'; end if;

  update public.wallets
    set available_balance = available_balance + v_reward
    where id = v_wallet
    returning available_balance into v_balance;

  update public.user_stakes
    set reward_claimed = reward_claimed + v_reward,
        last_reward_at = now()
    where id = v_stake.id;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values (v_user, v_wallet, 'stake', v_reward, v_balance, v_stake.id);

  if v_key is not null then
    perform public._idem_store(v_user, 'claim_reward', v_key, to_jsonb(v_reward));
  end if;
  return v_reward;
end $$;
revoke execute on function public.claim_reward(uuid, text) from public, anon;
grant execute on function public.claim_reward(uuid, text) to authenticated;

-- =========================
-- unstake
-- =========================
drop function if exists public.unstake(uuid);
create or replace function public.unstake(p_stake_id uuid, p_idem text default null)
returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_stake record;
  v_reward numeric;
  v_wallet uuid;
  v_balance numeric;
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_key is not null then
    perform public._idem_lock(v_user, 'unstake', v_key);
    v_cached := public._idem_get(v_user, 'unstake', v_key);
    if v_cached is not null then return (v_cached #>> '{}')::numeric; end if;
  end if;

  select s.id, s.user_id, s.pool_id, s.principal, s.last_reward_at, s.status, p.apy, p.asset_id
    into v_stake
    from public.user_stakes s join public.staking_pools p on p.id = s.pool_id
    where s.id = p_stake_id and s.user_id = v_user
    for update of s;
  if not found then raise exception 'stake not found'; end if;
  if v_stake.status <> 'active' then raise exception 'stake is not active'; end if;

  v_reward := public._pending_stake_reward(v_stake.principal, v_stake.apy, v_stake.last_reward_at, now());

  select w.id into v_wallet
    from public.wallets w
    where w.user_id = v_user and w.asset_id = v_stake.asset_id and w.wallet_type = 'spot'
    for update;
  if v_wallet is null then raise exception 'wallet not found'; end if;

  update public.wallets
    set available_balance = available_balance + v_stake.principal + v_reward,
        locked_balance = locked_balance - v_stake.principal
    where id = v_wallet and locked_balance >= v_stake.principal
    returning available_balance into v_balance;
  if not found then raise exception 'locked balance mismatch'; end if;

  update public.user_stakes
    set reward_claimed = reward_claimed + v_reward,
        last_reward_at = now(),
        status = 'unstaked',
        unstaked_at = now()
    where id = v_stake.id;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
  values (v_user, v_wallet, 'stake', v_stake.principal + v_reward, -v_stake.principal, v_balance, v_stake.id);

  if v_key is not null then
    perform public._idem_store(v_user, 'unstake', v_key, to_jsonb(v_reward));
  end if;
  return v_reward;
end $$;
revoke execute on function public.unstake(uuid, text) from public, anon;
grant execute on function public.unstake(uuid, text) to authenticated;

-- =========================
-- admin_review_withdrawal (admin-only; idempotent on same key for same admin)
-- =========================
drop function if exists public.admin_review_withdrawal(uuid, text, text);
create or replace function public.admin_review_withdrawal(p_request_id uuid, p_status text, p_notes text default null, p_idem text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := auth.uid();
  v_req public.deposit_withdrawals;
  v_wallet uuid;
  v_balance numeric;
  v_status text := lower(trim(coalesce(p_status, '')));
  v_ref uuid;
  v_key text := nullif(btrim(p_idem), '');
  v_cached jsonb;
  v_result jsonb;
begin
  if v_admin is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  if v_key is not null then
    perform public._idem_lock(v_admin, 'admin_review_withdrawal', v_key);
    v_cached := public._idem_get(v_admin, 'admin_review_withdrawal', v_key);
    if v_cached is not null then return v_cached; end if;
  end if;
  if v_status not in ('completed', 'rejected') then raise exception 'status must be completed or rejected'; end if;

  select * into v_req
  from public.deposit_withdrawals
  where id = p_request_id and kind = 'withdrawal'
  for update;
  if not found then raise exception 'withdrawal request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'withdrawal already reviewed'; end if;

  select w.id into v_wallet
  from public.wallets w
  where w.user_id = v_req.user_id and w.asset_id = v_req.asset_id and w.wallet_type = 'spot'
  for update;
  if v_wallet is null then raise exception 'wallet not found'; end if;

  v_ref := coalesce(v_req.tx_ref::uuid, v_req.id);

  if v_status = 'completed' then
    update public.wallets
      set locked_balance = locked_balance - v_req.amount
      where id = v_wallet and locked_balance >= v_req.amount
      returning available_balance into v_balance;
    if not found then raise exception 'locked balance mismatch'; end if;

    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
    values (v_req.user_id, v_wallet, 'withdraw', 0, -v_req.amount, v_balance, v_ref);

    update public.deposit_withdrawals
      set status = 'completed', updated_at = now()
      where id = p_request_id;
  else
    update public.wallets
      set available_balance = available_balance + v_req.amount,
          locked_balance = locked_balance - v_req.amount
      where id = v_wallet and locked_balance >= v_req.amount
      returning available_balance into v_balance;
    if not found then raise exception 'locked balance mismatch'; end if;

    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
    values (v_req.user_id, v_wallet, 'withdraw', v_req.amount, -v_req.amount, v_balance, v_ref);

    update public.deposit_withdrawals
      set status = 'rejected', updated_at = now()
      where id = p_request_id;
  end if;

  begin
    if to_regclass('public.audit_logs') is not null then
      execute 'insert into public.audit_logs (user_id, actor_id, action, entity_type, entity_id, metadata) values ($1,$2,$3,$4,$5,$6)'
      using v_req.user_id, v_admin, 'withdrawal.reviewed', 'deposit_withdrawal', p_request_id,
        jsonb_build_object('status', v_status, 'notes', nullif(trim(coalesce(p_notes,'')),''), 'amount', v_req.amount::text, 'user_id', v_req.user_id);
    end if;
  exception when others then
    null;
  end;

  v_result := jsonb_build_object('status', 'ok', 'request_id', p_request_id, 'withdrawal_status', v_status, 'available_balance', v_balance);
  if v_key is not null then
    perform public._idem_store(v_admin, 'admin_review_withdrawal', v_key, v_result);
  end if;
  return v_result;
end $$;
revoke execute on function public.admin_review_withdrawal(uuid, text, text, text) from public, anon;
grant execute on function public.admin_review_withdrawal(uuid, text, text, text) to authenticated;
