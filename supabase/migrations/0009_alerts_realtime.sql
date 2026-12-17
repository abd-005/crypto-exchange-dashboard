-- Alerts, notifications, and background order/alert processing.
-- Orders can fill while the page is closed because pg_cron runs the checks on the server.

create table public.price_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  symbol text not null,
  condition text not null check (condition in ('above', 'below')),
  target_price numeric(28,10) not null check (target_price > 0),
  triggered boolean not null default false,
  triggered_at timestamptz,
  created_at timestamptz not null default now()
);
create index price_alerts_user_time on public.price_alerts (user_id, created_at desc);
create index price_alerts_open on public.price_alerts (triggered, symbol) where not triggered;

revoke all on public.price_alerts from anon, authenticated;
grant select, insert, delete on public.price_alerts to authenticated;
alter table public.price_alerts enable row level security;
create policy "read own alerts" on public.price_alerts for select to authenticated using ((select auth.uid()) = user_id);
create policy "create own alert" on public.price_alerts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "delete own alert" on public.price_alerts for delete to authenticated using ((select auth.uid()) = user_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('order_filled', 'price_alert', 'system')),
  title text not null,
  body text not null,
  ref_id uuid,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_time on public.notifications (user_id, created_at desc);
create index notifications_user_unread on public.notifications (user_id, read) where not read;

revoke all on public.notifications from anon, authenticated;
grant select, update (read) on public.notifications to authenticated;
alter table public.notifications enable row level security;
create policy "read own notifications" on public.notifications for select to authenticated using ((select auth.uid()) = user_id);
create policy "mark own notifications read" on public.notifications for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create function public._notify(p_user uuid, p_kind text, p_title text, p_body text, p_ref uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, kind, title, body, ref_id)
  values (p_user, p_kind, p_title, p_body, p_ref);
end $$;
revoke execute on function public._notify(uuid, text, text, text, uuid) from public, anon, authenticated;

-- Replace fill to also create a notification. Same money logic as 0005, plus one notify call.
create or replace function public._fill_order(p_id uuid, p_price numeric, p_lock_logged boolean) returns void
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
  perform public._notify(o.user_id, 'order_filled', 'Order filled',
    o.side || ' ' || o.qty || ' ' || o.symbol || ' @ ' || p_price || ' USDT', o.id);
end $$;
revoke execute on function public._fill_order(uuid, numeric, boolean) from public, anon, authenticated;
-- Checks one user's open orders against live prices. Used by the UI (signed-in) and by cron.
create function public._process_orders_for_user(p_user uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  o record; r public.orders;
  v_prices jsonb := '{}';
  v_price numeric; v_count integer := 0;
begin
  for o in select id, symbol from public.orders
           where user_id = p_user and status = 'open' and order_type <> 'market' order by created_at loop
    v_price := (v_prices ->> o.symbol)::numeric;
    if v_price is null then
      begin
        v_price := public.market_price(o.symbol);
      exception when others then
        continue; -- skip this symbol if price is unavailable, try next run
      end;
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
revoke execute on function public._process_orders_for_user(uuid) from public, anon, authenticated;

-- Public wrapper: the signed-in user can only process their own orders.
create or replace function public.process_orders() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'not signed in'; end if;
  return public._process_orders_for_user(v_user);
end $$;
revoke execute on function public.process_orders() from public, anon;
grant execute on function public.process_orders() to authenticated;

-- Background: process all users that have open non-market orders.
create function public.process_open_orders_all() returns integer
language plpgsql security definer set search_path = '' as $$
declare u record; v_total integer := 0;
begin
  for u in select distinct user_id from public.orders where status = 'open' and order_type <> 'market' loop
    v_total := v_total + public._process_orders_for_user(u.user_id);
  end loop;
  return v_total;
end $$;
revoke execute on function public.process_open_orders_all() from public, anon, authenticated;

-- Price alerts: check all untriggered alerts and notify once.
create function public.process_price_alerts() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  a record; v_price numeric; v_prices jsonb := '{}'; v_count integer := 0;
begin
  for a in select id, user_id, symbol, condition, target_price from public.price_alerts where not triggered order by created_at loop
    v_price := (v_prices ->> a.symbol)::numeric;
    if v_price is null then
      begin
        v_price := public.market_price(a.symbol);
      exception when others then
        continue;
      end;
      v_prices := v_prices || jsonb_build_object(a.symbol, v_price);
    end if;
    if (a.condition = 'above' and v_price >= a.target_price) or (a.condition = 'below' and v_price <= a.target_price) then
      update public.price_alerts set triggered = true, triggered_at = now() where id = a.id and not triggered;
      if found then
        perform public._notify(a.user_id, 'price_alert', a.symbol || ' price alert',
          a.symbol || ' is ' || a.condition || ' ' || a.target_price || ' USDT (now ' || v_price || ')', a.id);
        v_count := v_count + 1;
      end if;
    end if;
  end loop;
  return v_count;
end $$;
revoke execute on function public.process_price_alerts() from public, anon, authenticated;

-- Realtime: let signed-in clients receive their own row changes.
alter publication supabase_realtime add table public.wallets, public.orders, public.notifications;

-- Run order/alert checks every minute from the database (works even when no browser is open).
do $cron$
begin
  create extension if not exists pg_cron with schema extensions;
  if not exists (select 1 from cron.job where jobname = 'nexa-process-orders') then
    perform cron.schedule('nexa-process-orders', '* * * * *', $q$select public.process_open_orders_all()$q$);
  end if;
  if not exists (select 1 from cron.job where jobname = 'nexa-process-alerts') then
    perform cron.schedule('nexa-process-alerts', '* * * * *', $q$select public.process_price_alerts()$q$);
  end if;
exception when others then
  raise notice 'pg_cron not scheduled (%). Run process_orders/process_price_alerts via external scheduler.', sqlerrm;
end $cron$;


