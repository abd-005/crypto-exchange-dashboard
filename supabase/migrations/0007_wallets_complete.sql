-- Block B: complete wallets (deposit/withdraw/transfer + ledger support)
-- Money moves only inside SECURITY DEFINER RPCs. Balances/ledger remain append-only.

alter table public.ledger_entries drop constraint if exists ledger_entries_entry_type_check;
alter table public.ledger_entries
  add constraint ledger_entries_entry_type_check
  check (entry_type in ('deposit', 'withdraw', 'trade', 'swap', 'stake', 'fee', 'transfer'));

create table if not exists public.deposit_withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  asset_id smallint not null references public.assets,
  kind text not null check (kind in ('deposit', 'withdrawal')),
  status text not null check (status in ('pending', 'completed', 'cancelled', 'rejected')),
  amount numeric(28,10) not null check (amount > 0),
  address text not null,
  network text not null default 'sandbox',
  tx_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index deposit_withdrawals_user_time on public.deposit_withdrawals (user_id, created_at desc);
create index deposit_withdrawals_status on public.deposit_withdrawals (status, created_at desc);

revoke all on public.deposit_withdrawals from anon, authenticated;
grant select on public.deposit_withdrawals to authenticated;
alter table public.deposit_withdrawals enable row level security;
create policy "read own deposit_withdrawals" on public.deposit_withdrawals
  for select to authenticated using ((select auth.uid()) = user_id);

-- Sandbox deposit address per asset/wallet. Deterministic-looking but random once.
create or replace function public.ensure_deposit_address(p_symbol text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_wallet uuid;
  v_addr text;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  select w.id, w.deposit_address into v_wallet, v_addr
  from public.wallets w
  join public.assets a on a.id = w.asset_id
  where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = p_symbol and a.is_active
  for update of w;
  if v_wallet is null then raise exception 'wallet not found'; end if;
  if v_addr is null or v_addr = '' then
    v_addr := 'nexa_' || lower(p_symbol) || '_' || replace(substr(v_wallet::text, 1, 12), '-', '');
    update public.wallets set deposit_address = v_addr where id = v_wallet;
  end if;
  return v_addr;
end $$;

create or replace function public.transfer_funds(p_recipient_email text, p_symbol text, p_amount numeric)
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
begin
  if v_user is null then raise exception 'not signed in'; end if;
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

  -- Lock both wallets in id order to avoid deadlocks.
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

  return jsonb_build_object(
    'status', 'ok',
    'ref_id', v_ref,
    'symbol', v_symbol,
    'amount', v_amount,
    'sender_balance', v_sender_balance
  );
end $$;

create or replace function public.request_withdrawal(p_symbol text, p_amount numeric, p_address text)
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
begin
  if v_user is null then raise exception 'not signed in'; end if;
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

  return jsonb_build_object(
    'status', 'pending',
    'request_id', v_request_id,
    'symbol', v_symbol,
    'amount', v_amount,
    'fee', v_fee,
    'available_balance', v_balance
  );
end $$;

revoke execute on function public.ensure_deposit_address(text) from public, anon;
revoke execute on function public.transfer_funds(text, text, numeric) from public, anon;
revoke execute on function public.request_withdrawal(text, text, numeric) from public, anon;
grant execute on function public.ensure_deposit_address(text) to authenticated;
grant execute on function public.transfer_funds(text, text, numeric) to authenticated;
grant execute on function public.request_withdrawal(text, text, numeric) to authenticated;

