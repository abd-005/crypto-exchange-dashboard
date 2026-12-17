-- Spot orders: market, limit and stop-limit. The quote coin is always USDT.
-- Money held for an open order moves from "available" to "locked" and returns on fill or cancel.
-- Orders fill against the live market price (there is no second trader), with a 0.1% fee.

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  symbol text not null,
  side text not null check (side in ('buy', 'sell')),
  order_type text not null check (order_type in ('market', 'limit', 'stop_limit')),
  qty numeric(28,10) not null check (qty > 0),
  limit_price numeric(28,10),
  stop_price numeric(28,10),
  triggered boolean not null default false,
  status text not null default 'open' check (status in ('open', 'filled', 'cancelled')),
  locked numeric(28,10) not null default 0,
  fill_price numeric(28,10),
  fee numeric(28,10),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index orders_user_status on public.orders (user_id, status, created_at desc);

revoke all on public.orders from anon, authenticated;
grant select on public.orders to authenticated;
alter table public.orders enable row level security;
create policy "read own orders" on public.orders for select to authenticated using ((select auth.uid()) = user_id);

create function public._wallet(p_user uuid, p_symbol text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select w.id into v_id from public.wallets w join public.assets a on a.id = w.asset_id
    where w.user_id = p_user and w.wallet_type = 'spot' and a.symbol = p_symbol and a.is_active;
  if v_id is null then raise exception 'wallet not found'; end if;
  return v_id;
end $$;

-- Settles one open order at p_price. p_lock_logged is false when the lock and the fill
-- happen in the same call, so the ledger shows only the net change.
create function public._fill_order(p_id uuid, p_price numeric, p_lock_logged boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  v_fee constant numeric := 0.001;
  v_usdt uuid; v_base uuid;
  v_cost numeric; v_recv numeric; v_refund numeric; v_fee_paid numeric; v_hide numeric; v_bal numeric;
begin
  select * into o from public.orders where id = p_id and status = 'open' for update;
  if not found then return; end if;
  v_usdt := public._wallet(o.user_id, 'USDT');
  v_base := public._wallet(o.user_id, o.symbol);
  perform 1 from public.wallets where id in (v_usdt, v_base) order by id for update;
  v_cost := trunc(o.qty * p_price, 10);
  v_hide := case when p_lock_logged then 0 else o.locked end;

  if o.side = 'buy' then
    v_recv := trunc(o.qty * (1 - v_fee), 10);
    v_refund := o.locked - v_cost;
    v_fee_paid := o.qty - v_recv;
    update public.wallets set locked_balance = locked_balance - o.locked, available_balance = available_balance + v_refund
      where id = v_usdt returning available_balance into v_bal;
    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
      values (o.user_id, v_usdt, 'trade', v_refund - v_hide, v_hide - o.locked, v_bal, o.id);
    update public.wallets set available_balance = available_balance + v_recv where id = v_base returning available_balance into v_bal;
    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
      values (o.user_id, v_base, 'trade', v_recv, v_bal, o.id);
  else
    v_recv := trunc(v_cost * (1 - v_fee), 10);
    v_fee_paid := v_cost - v_recv;
    update public.wallets set locked_balance = locked_balance - o.locked where id = v_base returning available_balance into v_bal;
    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
      values (o.user_id, v_base, 'trade', -v_hide, v_hide - o.locked, v_bal, o.id);
    update public.wallets set available_balance = available_balance + v_recv where id = v_usdt returning available_balance into v_bal;
    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
      values (o.user_id, v_usdt, 'trade', v_recv, v_bal, o.id);
  end if;

  update public.orders set status = 'filled', fill_price = p_price, fee = v_fee_paid, locked = 0, closed_at = now() where id = o.id;
end $$;
revoke execute on function public._wallet(uuid, text) from public, anon, authenticated;
revoke execute on function public._fill_order(uuid, numeric, boolean) from public, anon, authenticated;

create function public.place_order(p_symbol text, p_side text, p_type text, p_qty numeric,
  p_limit_price numeric default null, p_stop_price numeric default null) returns uuid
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
begin
  if v_user is null then raise exception 'not signed in'; end if;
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
  return v_id;
end $$;

create function public.cancel_order(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  o public.orders;
  v_usdt uuid; v_base uuid; v_funding uuid; v_bal numeric;
begin
  if v_user is null then raise exception 'not signed in'; end if;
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
end $$;

-- Checks the caller's open orders against the live price. The trade page calls this every few seconds.
create function public.process_orders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  o record; r public.orders;
  v_prices jsonb := '{}';
  v_price numeric; v_count integer := 0;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  for o in select id, symbol from public.orders
           where user_id = v_user and status = 'open' and order_type <> 'market' order by created_at loop
    v_price := (v_prices ->> o.symbol)::numeric;
    if v_price is null then
      v_price := public.market_price(o.symbol);
      v_prices := v_prices || jsonb_build_object(o.symbol, v_price);
    end if;
    select * into r from public.orders where id = o.id and status = 'open' for update;
    if not found then continue; end if;
    if r.order_type = 'stop_limit' and not r.triggered
       and ((r.side = 'buy' and v_price >= r.stop_price) or (r.side = 'sell' and v_price <= r.stop_price)) then
      update public.orders set triggered = true where id = r.id;
      r.triggered := true;
    end if;
    if (r.order_type = 'limit' or r.triggered)
       and ((r.side = 'buy' and v_price <= r.limit_price) or (r.side = 'sell' and v_price >= r.limit_price)) then
      perform public._fill_order(r.id, v_price, true);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

revoke execute on function public.place_order(text, text, text, numeric, numeric, numeric) from public, anon;
revoke execute on function public.cancel_order(uuid) from public, anon;
revoke execute on function public.process_orders() from public, anon;
grant execute on function public.place_order(text, text, text, numeric, numeric, numeric) to authenticated;
grant execute on function public.cancel_order(uuid) to authenticated;
grant execute on function public.process_orders() to authenticated;
