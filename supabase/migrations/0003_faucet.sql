-- Test faucet: gives a signed-in user free test USDT, at most once per 24 hours.
-- A function call is one transaction, so the wallet update and the ledger row
-- are saved together or not at all.

create function public.claim_faucet() returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();           -- taken from the login token, never from the browser
  v_amount constant numeric := 1000;   -- fixed on the server
  v_wallet uuid;
  v_balance numeric;
begin
  if v_user is null then
    raise exception 'not signed in';
  end if;

  -- Lock the wallet row so two fast clicks run one after the other.
  select w.id into v_wallet
  from public.wallets w join public.assets a on a.id = w.asset_id
  where w.user_id = v_user and a.symbol = 'USDT' and w.wallet_type = 'spot'
  for update of w;

  if v_wallet is null then
    raise exception 'wallet not found';
  end if;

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

  return v_balance;
end $$;

revoke execute on function public.claim_faucet() from public, anon;
grant execute on function public.claim_faucet() to authenticated;
