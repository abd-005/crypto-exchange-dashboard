-- Block B RLS / money-path checks (run in SQL editor or via MCP execute_sql). ROLLED BACK.
-- Covers: read-own works, cross-user denied, anon denied, direct writes denied, ledger equals wallet.
begin;

do $$
declare
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_asset smallint;
  v_w1 uuid;
  v_w2 uuid;
  v_bal numeric;
  v_sum numeric;
  v_count int;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values
    (v_u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wallet-test-1@example.com', 'x', now(), '{}'::jsonb, now(), now()),
    (v_u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wallet-test-2@example.com', 'x', now(), '{}'::jsonb, now(), now());

  select id into v_asset from public.assets where symbol = 'USDT';
  select id into v_w1 from public.wallets where user_id = v_u1 and asset_id = v_asset and wallet_type = 'spot';
  select id into v_w2 from public.wallets where user_id = v_u2 and asset_id = v_asset and wallet_type = 'spot';
  if v_w1 is null or v_w2 is null then raise exception 'wallets not created for test users'; end if;

  update public.wallets set available_balance = 100 where id = v_w1;
  update public.wallets set available_balance = 10 where id = v_w2;
  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values
    (v_u1, v_w1, 'deposit', 100, 100, gen_random_uuid()),
    (v_u2, v_w2, 'deposit', 10, 10, gen_random_uuid());

  -- transfer_funds as u1
  perform set_config('request.jwt.claim.sub', v_u1::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('role', 'authenticated', true);

  perform public.transfer_funds('wallet-test-2@example.com', 'USDT', 25);

  -- read-own works
  select count(*) into v_count from public.wallets where user_id = v_u1;
  if v_count = 0 then raise exception 'read-own wallets failed'; end if;
  select count(*) into v_count from public.ledger_entries where user_id = v_u1;
  if v_count = 0 then raise exception 'read-own ledger failed'; end if;
  select count(*) into v_count from public.deposit_withdrawals where user_id = v_u1;
  if v_count <> 0 then raise exception 'unexpected deposit_withdrawals rows'; end if;

  -- cross-user denied
  select count(*) into v_count from public.wallets where user_id = v_u2;
  if v_count <> 0 then raise exception 'cross-user wallets leak'; end if;
  select count(*) into v_count from public.ledger_entries where user_id = v_u2;
  if v_count <> 0 then raise exception 'cross-user ledger leak'; end if;

  -- direct writes denied (RLS/privilege)
  begin
    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after)
    values (v_u1, v_w1, 'deposit', 1, 999);
    raise exception 'direct ledger insert should have failed';
  exception when others then
    if sqlerrm = 'direct ledger insert should have failed' then raise; end if;
  end;
  begin
    update public.wallets set available_balance = 999999 where id = v_w1;
    raise exception 'direct wallet update should have failed';
  exception when others then
    if sqlerrm = 'direct wallet update should have failed' then raise; end if;
  end;
  begin
    insert into public.deposit_withdrawals (user_id, asset_id, kind, status, amount, address)
    values (v_u1, v_asset, 'withdrawal', 'pending', 1, 'x');
    raise exception 'direct deposit_withdrawals insert should have failed';
  exception when others then
    if sqlerrm = 'direct deposit_withdrawals insert should have failed' then raise; end if;
  end;

  -- withdrawal request works and locks funds
  perform public.request_withdrawal('USDT', 10, 'sandbox-dest-address');

  -- verify as admin that ledger equals wallet for both users
  perform set_config('role', 'postgres', true);
  select available_balance into v_bal from public.wallets where id = v_w1;
  select coalesce(sum(delta_available),0) into v_sum from public.ledger_entries where wallet_id = v_w1;
  if v_bal <> 65 then raise exception 'wallet/ledger mismatch u1: wallet=% expected 65', v_bal; end if;
  if v_sum <> 65 then raise exception 'ledger sum mismatch u1: sum=% expected 65', v_sum; end if;

  select available_balance into v_bal from public.wallets where id = v_w2;
  select coalesce(sum(delta_available),0) into v_sum from public.ledger_entries where wallet_id = v_w2;
  if v_bal <> 35 then raise exception 'wallet/ledger mismatch u2: wallet=% expected 35', v_bal; end if;
  if v_sum <> 35 then raise exception 'ledger sum mismatch u2: sum=% expected 35', v_sum; end if;

  select locked_balance into v_bal from public.wallets where id = v_w1;
  if v_bal <> 10 then raise exception 'locked balance mismatch: %', v_bal; end if;
  select count(*) into v_count from public.deposit_withdrawals where user_id = v_u1 and kind='withdrawal' and status='pending' and amount=10;
  if v_count <> 1 then raise exception 'withdrawal row missing'; end if;

  -- anon denied (privilege or RLS denies access)
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  begin
    select count(*) into v_count from public.wallets;
    if v_count <> 0 then raise exception 'anon can read wallets'; end if;
  exception when others then
    if sqlerrm = 'anon can read wallets' then raise; end if;
  end;
  begin
    select count(*) into v_count from public.ledger_entries;
    if v_count <> 0 then raise exception 'anon can read ledger'; end if;
  exception when others then
    if sqlerrm = 'anon can read ledger' then raise; end if;
  end;
  begin
    select count(*) into v_count from public.deposit_withdrawals;
    if v_count <> 0 then raise exception 'anon can read deposit_withdrawals'; end if;
  exception when others then
    if sqlerrm = 'anon can read deposit_withdrawals' then raise; end if;
  end;

  raise notice 'BLOCK B RLS TESTS PASSED';
end $$;

rollback;
