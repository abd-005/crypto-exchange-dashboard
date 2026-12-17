-- PnL analytics. Swaps now keep the prices they used, so cost basis can follow a coin
-- through spot orders AND swaps. Method: weighted average cost, everything valued in USDT.

create table public.swaps (
  id uuid primary key,                       -- same id as ref_id on the two ledger rows
  user_id uuid not null references auth.users on delete restrict,
  from_asset_id smallint not null references public.assets,
  to_asset_id smallint not null references public.assets,
  from_amount numeric(28,10) not null,
  to_amount numeric(28,10) not null,
  rate_used numeric(28,10) not null,         -- coins received per 1 coin paid
  from_price numeric(28,10) not null,        -- USDT price of each coin at swap time
  to_price numeric(28,10) not null,
  created_at timestamptz not null default now()
);
create index swaps_user_time on public.swaps (user_id, created_at);
revoke all on public.swaps from anon, authenticated;
grant select on public.swaps to authenticated;
alter table public.swaps enable row level security;
create policy "read own swaps" on public.swaps for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.swap_assets(p_from text, p_to text, p_amount numeric) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_fee constant numeric := 0.001;   -- 0.1%
  v_amount numeric := trunc(p_amount, 10);
  v_from uuid; v_to uuid; v_from_asset smallint; v_to_asset smallint;
  v_from_price numeric; v_to_price numeric; v_out numeric;
  v_from_balance numeric; v_to_balance numeric;
  v_ref uuid := gen_random_uuid();
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_amount is null or v_amount in ('NaN', 'Infinity', '-Infinity') or v_amount <= 0 then
    raise exception 'enter an amount above zero';
  end if;
  if p_from = p_to then raise exception 'choose two different coins'; end if;

  select w.id, a.id into v_from, v_from_asset from public.wallets w join public.assets a on a.id = w.asset_id
    where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = p_from and a.is_active;
  select w.id, a.id into v_to, v_to_asset from public.wallets w join public.assets a on a.id = w.asset_id
    where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = p_to and a.is_active;
  if v_from is null or v_to is null then raise exception 'wallet not found'; end if;

  v_from_price := public.market_price(p_from);
  if v_amount * v_from_price < 1 then raise exception 'minimum swap is 1 USDT'; end if;
  v_to_price := public.market_price(p_to);
  v_out := trunc(v_amount * v_from_price / v_to_price * (1 - v_fee), 10);

  perform 1 from public.wallets where id in (v_from, v_to) order by id for update;

  update public.wallets set available_balance = available_balance - v_amount
    where id = v_from and available_balance >= v_amount returning available_balance into v_from_balance;
  if not found then raise exception 'not enough balance'; end if;

  update public.wallets set available_balance = available_balance + v_out
    where id = v_to returning available_balance into v_to_balance;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values (v_user, v_from, 'swap', -v_amount, v_from_balance, v_ref),
         (v_user, v_to, 'swap', v_out, v_to_balance, v_ref);
  insert into public.swaps (id, user_id, from_asset_id, to_asset_id, from_amount, to_amount, rate_used, from_price, to_price)
  values (v_ref, v_user, v_from_asset, v_to_asset, v_amount, v_out, v_out / v_amount, v_from_price, v_to_price);
  return v_out;
end $$;

-- One row per coin: what is held, average entry price, cost, realized PnL and fees (fees in USDT).
-- Runs as the caller, so Row Level Security shows only the caller's own orders and swaps.
create function public.portfolio_pnl()
returns table (symbol text, units numeric, avg_cost numeric, cost_basis numeric, realized_pnl numeric, fees_paid numeric)
language plpgsql stable set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  e record;
  u jsonb := '{}'; c jsonb := '{}'; r jsonb := '{}'; f jsonb := '{}';   -- units, cost, realized, fees per coin
  v_sell_sym text; v_sell_qty numeric; v_sell_proceeds numeric;
  v_buy_sym text; v_buy_units numeric; v_buy_cost numeric;
  v_fee_sym text; v_fee numeric;
  v_units numeric; v_cost numeric; v_basis numeric;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  for e in
    select o.closed_at as at, 'order'::text as kind, o.side as side, o.symbol as sym_a, null::text as sym_b,
           o.qty as amt_a, null::numeric as amt_b, o.fill_price as price_a, null::numeric as price_b, o.fee as fee
      from public.orders o where o.user_id = v_user and o.status = 'filled'
    union all
    select s.created_at, 'swap', null, fa.symbol, ta.symbol, s.from_amount, s.to_amount, s.from_price, s.to_price, null
      from public.swaps s join public.assets fa on fa.id = s.from_asset_id join public.assets ta on ta.id = s.to_asset_id
      where s.user_id = v_user
    order by at
  loop
    v_sell_sym := null; v_buy_sym := null; v_fee_sym := null; v_fee := 0;
    if e.kind = 'order' and e.side = 'buy' then
      -- the fee was taken in coins, so fewer coins arrive for the same USDT
      v_buy_sym := e.sym_a; v_buy_units := e.amt_a - e.fee; v_buy_cost := e.amt_a * e.price_a;
      v_fee_sym := e.sym_a; v_fee := e.fee * e.price_a;
    elsif e.kind = 'order' then
      v_sell_sym := e.sym_a; v_sell_qty := e.amt_a; v_sell_proceeds := e.amt_a * e.price_a - e.fee;
      v_fee_sym := e.sym_a; v_fee := e.fee;
    else
      -- a swap sells the "from" coin for what the "to" coin is worth, and buys the "to" coin at that value
      if e.sym_a <> 'USDT' then
        v_sell_sym := e.sym_a; v_sell_qty := e.amt_a; v_sell_proceeds := e.amt_b * e.price_b;
      end if;
      if e.sym_b <> 'USDT' then
        v_buy_sym := e.sym_b; v_buy_units := e.amt_b;
        v_buy_cost := case when e.sym_a = 'USDT' then e.amt_a else e.amt_b * e.price_b end;
      end if;
      v_fee_sym := case when e.sym_a <> 'USDT' then e.sym_a else e.sym_b end;
      v_fee := e.amt_a * e.price_a - e.amt_b * e.price_b;
    end if;

    if v_sell_sym is not null then
      v_units := coalesce((u ->> v_sell_sym)::numeric, 0);
      v_cost := coalesce((c ->> v_sell_sym)::numeric, 0);
      v_basis := case when v_units > 0 then v_cost / v_units * least(v_sell_qty, v_units) else 0 end;
      r := jsonb_set(r, array[v_sell_sym], to_jsonb(coalesce((r ->> v_sell_sym)::numeric, 0) + v_sell_proceeds - v_basis), true);
      u := jsonb_set(u, array[v_sell_sym], to_jsonb(greatest(v_units - v_sell_qty, 0)), true);
      c := jsonb_set(c, array[v_sell_sym], to_jsonb(case when v_units - v_sell_qty > 0 then v_cost - v_basis else 0 end), true);
    end if;
    if v_buy_sym is not null then
      u := jsonb_set(u, array[v_buy_sym], to_jsonb(coalesce((u ->> v_buy_sym)::numeric, 0) + v_buy_units), true);
      c := jsonb_set(c, array[v_buy_sym], to_jsonb(coalesce((c ->> v_buy_sym)::numeric, 0) + v_buy_cost), true);
    end if;
    if v_fee_sym is not null then
      f := jsonb_set(f, array[v_fee_sym], to_jsonb(coalesce((f ->> v_fee_sym)::numeric, 0) + v_fee), true);
    end if;
  end loop;

  return query
    select k, coalesce((u ->> k)::numeric, 0),
           case when coalesce((u ->> k)::numeric, 0) > 0 then (c ->> k)::numeric / (u ->> k)::numeric else 0 end,
           coalesce((c ->> k)::numeric, 0), coalesce((r ->> k)::numeric, 0), coalesce((f ->> k)::numeric, 0)
    from (select jsonb_object_keys(u) as k union select jsonb_object_keys(r) union select jsonb_object_keys(f)) keys
    order by k;
end $$;

revoke execute on function public.swap_assets(text, text, numeric) from public, anon;
grant execute on function public.swap_assets(text, text, numeric) to authenticated;
revoke execute on function public.portfolio_pnl() from public, anon;
grant execute on function public.portfolio_pnl() to authenticated;
