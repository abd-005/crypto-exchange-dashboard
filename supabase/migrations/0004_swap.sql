-- Instant swap. The database fetches the price itself, so the browser cannot choose it.
create extension if not exists http with schema extensions;

create function public.market_price(p_symbol text) returns numeric
language plpgsql security definer set search_path = '' as $$
declare r extensions.http_response;
begin
  if p_symbol = 'USDT' then return 1; end if;
  select * into r from extensions.http_get('https://data-api.binance.vision/api/v3/ticker/price?symbol=' || p_symbol || 'USDT');
  if r.status <> 200 then raise exception 'price unavailable, try again'; end if;
  return (r.content::json ->> 'price')::numeric;
end $$;
revoke execute on function public.market_price(text) from public, anon, authenticated;

create function public.swap_assets(p_from text, p_to text, p_amount numeric) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_fee constant numeric := 0.001;   -- 0.1%
  v_amount numeric := trunc(p_amount, 10);
  v_from uuid; v_to uuid; v_from_price numeric; v_out numeric;
  v_from_balance numeric; v_to_balance numeric;
  v_ref uuid := gen_random_uuid();
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_amount is null or v_amount in ('NaN', 'Infinity', '-Infinity') or v_amount <= 0 then
    raise exception 'enter an amount above zero';
  end if;
  if p_from = p_to then raise exception 'choose two different coins'; end if;

  -- Only symbols that match the user's own wallets get through, so the price URL is safe.
  select w.id into v_from from public.wallets w join public.assets a on a.id = w.asset_id
    where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = p_from and a.is_active;
  select w.id into v_to from public.wallets w join public.assets a on a.id = w.asset_id
    where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = p_to and a.is_active;
  if v_from is null or v_to is null then raise exception 'wallet not found'; end if;

  v_from_price := public.market_price(p_from);
  if v_amount * v_from_price < 1 then raise exception 'minimum swap is 1 USDT'; end if;
  v_out := trunc(v_amount * v_from_price / public.market_price(p_to) * (1 - v_fee), 10);

  -- Lock both wallets, always in the same order, so two swaps cannot deadlock.
  perform 1 from public.wallets where id in (v_from, v_to) order by id for update;

  update public.wallets set available_balance = available_balance - v_amount
    where id = v_from and available_balance >= v_amount returning available_balance into v_from_balance;
  if not found then raise exception 'not enough balance'; end if;

  update public.wallets set available_balance = available_balance + v_out
    where id = v_to returning available_balance into v_to_balance;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values (v_user, v_from, 'swap', -v_amount, v_from_balance, v_ref),
         (v_user, v_to, 'swap', v_out, v_to_balance, v_ref);
  return v_out;
end $$;
revoke execute on function public.swap_assets(text, text, numeric) from public, anon;
grant execute on function public.swap_assets(text, text, numeric) to authenticated;
