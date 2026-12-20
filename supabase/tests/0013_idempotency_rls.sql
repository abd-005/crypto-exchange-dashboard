-- 0013 idempotency/RLS test. Runs in a transaction and rolls back.
-- Covers: duplicate key returns same result without double-applying balance movement,
-- cross-user key isolation, and anon denied on idempotency table / RPCs.

begin;

do $$
declare
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_w1 uuid;
  v_w2 uuid;
  v_asset smallint;
  v_bal1 numeric;
  v_bal2 numeric;
  v_sum numeric;
  v_rows int;
  v_r1 numeric;
  v_r2 numeric;
  v_j1 jsonb;
  v_j2 jsonb;
  v_key text := 'test-key-1';
  v_count int;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values
    (v_u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'idem-u1@test.local', 'x', now(), '{}'::jsonb, now(), now()),
    (v_u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'idem-u2@test.local', 'x', now(), '{}'::jsonb, now(), now());

  select id into v_asset from public.assets where symbol = 'USDT';
  select id into v_w1 from public.wallets where user_id = v_u1 and asset_id = v_asset and wallet_type = 'spot';
  select id into v_w2 from public.wallets where user_id = v_u2 and asset_id = v_asset and wallet_type = 'spot';
  if v_w1 is null or v_w2 is null then raise exception 'fixture missing wallets'; end if;

  -- Seed balances for transfer test (as table owner context).
  update public.wallets set available_balance = 100, locked_balance = 0 where id = v_w1;
  update public.wallets set available_balance = 10, locked_balance = 0 where id = v_w2;
  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values
    (v_u1, v_w1, 'deposit', 100, 100, gen_random_uuid()),
    (v_u2, v_w2, 'deposit', 10, 10, gen_random_uuid());

  -- ===== As user 1: transfer with idempotency =====
  perform set_config('request.jwt.claim.sub', v_u1::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_u1::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;

  v_j1 := public.transfer_funds('idem-u2@test.local', 'USDT', 25, v_key);
  v_j2 := public.transfer_funds('idem-u2@test.local', 'USDT', 25, v_key);

  if (v_j1 ->> 'ref_id') is distinct from (v_j2 ->> 'ref_id') then
    raise exception 'duplicate key returned different ref_id: % vs %', v_j1 ->> 'ref_id', v_j2 ->> 'ref_id';
  end if;
  if (v_j1 ->> 'sender_balance') is distinct from (v_j2 ->> 'sender_balance') then
    raise exception 'duplicate key returned different sender_balance';
  end if;
  if (v_j1 ->> 'amount')::numeric <> 25 then raise exception 'unexpected amount in result'; end if;

  -- Verify no double-apply: only one transfer's ledger entries exist.
  reset role;
  select available_balance into v_bal1 from public.wallets where id = v_w1;
  select available_balance into v_bal2 from public.wallets where id = v_w2;
  if v_bal1 <> 75 then raise exception 'sender balance double-applied: %', v_bal1; end if;
  if v_bal2 <> 35 then raise exception 'recipient balance double-applied: %', v_bal2; end if;

  select coalesce(sum(delta_available),0) into v_sum from public.ledger_entries where wallet_id = v_w1;
  if v_sum <> 75 then raise exception 'sender ledger sum wrong: %', v_sum; end if;
  select coalesce(sum(delta_available),0) into v_sum from public.ledger_entries where wallet_id = v_w2;
  if v_sum <> 35 then raise exception 'recipient ledger sum wrong: %', v_sum; end if;

  -- Exactly one stored idempotency row for this action.
  select count(*) into v_count from public.idempotency_keys where user_id = v_u1 and rpc_name = 'transfer_funds' and idem_key = v_key;
  if v_count <> 1 then raise exception 'idempotency key row missing/duplicated: %', v_count; end if;

  -- ===== Cross-user isolation: user 2 cannot read user 1's key row =====
  perform set_config('request.jwt.claim.sub', v_u2::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_u2::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.idempotency_keys where user_id = v_u1;
  if v_count <> 0 then raise exception 'cross-user idempotency key leak'; end if;

  -- User 2 using same key string must NOT replay user 1's result; it should execute its own action.
  -- Give user 2 enough balance then transfer back 5 with same key value.
  reset role;
  update public.wallets set available_balance = 35 where id = v_w2; -- already 35
  perform set_config('request.jwt.claim.sub', v_u2::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_u2::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  v_j1 := public.transfer_funds('idem-u1@test.local', 'USDT', 5, v_key);
  if (v_j1 ->> 'status') <> 'ok' then raise exception 'user2 transfer failed'; end if;
  reset role;
  select available_balance into v_bal2 from public.wallets where id = v_w2;
  if v_bal2 <> 30 then raise exception 'cross-user key replay affected balance: %', v_bal2; end if;

  -- ===== Anon denied =====
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claims', '{}'::jsonb::text, true);
  set local role anon;
  begin
    select count(*) into v_count from public.idempotency_keys;
    if v_count <> 0 then raise exception 'anon can read idempotency keys'; end if;
  exception when insufficient_privilege then
    null; -- expected: no select privilege for anon role on table
  end;

  begin
    perform public.transfer_funds('idem-u2@test.local', 'USDT', 1, 'anon-key');
    raise exception 'anon transfer should fail';
  exception when others then
    if sqlerrm = 'anon transfer should fail' then raise; end if;
  end;

  reset role;
  raise notice '0013 idempotency test passed';
end $$;

rollback;
