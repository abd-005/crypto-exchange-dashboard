-- RLS / staking test (rolled back). Run in Supabase SQL editor as postgres/service role.
-- Covers: read-own works, cross-user denied, anon denied, direct writes denied, reward/ledger math.

begin;

do $$
declare
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_pool uuid;
  v_asset smallint;
  v_stake uuid;
  v_wallet uuid;
  v_claimed numeric;
  v_reward numeric;
  v_avail numeric;
  v_locked numeric;
  v_ledger_sum numeric;
  v_rows int;
  v_anon_denied boolean := false;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values
    (v_u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'stake-u1@test.local', 'x', now(), '{}'::jsonb, now(), now()),
    (v_u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'stake-u2@test.local', 'x', now(), '{}'::jsonb, now(), now());

  select p.id, p.asset_id into v_pool, v_asset from public.staking_pools p join public.assets a on a.id = p.asset_id where a.symbol = 'USDT' and p.is_active limit 1;
  select id into v_wallet from public.wallets where user_id = v_u1 and asset_id = v_asset and wallet_type = 'spot';
  if v_pool is null or v_wallet is null then raise exception 'fixture missing'; end if;

  update public.wallets set available_balance = 1000, locked_balance = 0 where id = v_wallet;
  -- Seed the matching ledger entry so the final ledger == wallet invariant is meaningful.
  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
    values (v_u1, v_wallet, 'deposit', 1000, 1000, gen_random_uuid());

  -- stake 100 USDT as user 1
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_u1::text, true);
  perform set_config('role', 'authenticated', true);
  v_stake := public.stake(v_pool, 100);

  -- own read works
  select count(*) into v_rows from public.user_stakes where id = v_stake;
  if v_rows <> 1 then raise exception 'read own stake failed'; end if;
  select count(*) into v_rows from public.staking_pools where id = v_pool;
  if v_rows < 1 then raise exception 'read pool failed'; end if;

  -- cross-user denied
  perform set_config('request.jwt.claim.sub', v_u2::text, true);
  select count(*) into v_rows from public.user_stakes where id = v_stake;
  if v_rows <> 0 then raise exception 'cross-user stake leak'; end if;

  -- direct writes denied (authenticated)
  begin
    insert into public.user_stakes (user_id, pool_id, principal) values (v_u2, v_pool, 1);
    raise exception 'direct insert should fail';
  exception when others then
    if SQLERRM = 'direct insert should fail' then raise; end if;
  end;
  begin
    update public.user_stakes set principal = 999 where id = v_stake;
    raise exception 'direct update should fail';
  exception when others then
    if SQLERRM = 'direct update should fail' then raise; end if;
  end;

  -- anon denied
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('role', 'anon', true);
  begin
    select count(*) into v_rows from public.user_stakes;
    if v_rows <> 0 then raise exception 'anon stake leak'; end if;
  exception when insufficient_privilege then
    null; -- anon has no read privilege; denial is the expected result
  end;
  begin
    perform public.stake(v_pool, 1);
  exception when others then
    v_anon_denied := true;
  end;
  if not v_anon_denied then raise exception 'anon stake should fail'; end if;

  -- reward math + claim as owner
  -- Backdate the fixture as the owner role (postgres), not as authenticated: direct authenticated writes must stay denied.
  perform set_config('role', 'postgres', true);
  update public.user_stakes set last_reward_at = now() - interval '365 days' where id = v_stake;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_u1::text, true);
  perform set_config('role', 'authenticated', true);
  v_claimed := public.claim_reward(v_stake);
  if abs(v_claimed - 8.0000000000) > 0.0001 then raise exception 'reward mismatch: %', v_claimed; end if;

  select reward_claimed into v_reward from public.user_stakes where id = v_stake;
  if abs(v_reward - v_claimed) > 0.0000001 then raise exception 'reward_claimed mismatch'; end if;

  -- unstake returns principal + no extra reward (just claimed)
  v_claimed := public.unstake(v_stake);
  if abs(v_claimed) > 0.0001 then raise exception 'unstake reward should be ~0, got %', v_claimed; end if;
  if (select status from public.user_stakes where id = v_stake) <> 'unstaked' then raise exception 'unstake status mismatch'; end if;

  -- ledger equals wallet
  select available_balance, locked_balance into v_avail, v_locked from public.wallets where id = v_wallet;
  select coalesce(sum(delta_available), 0) into v_ledger_sum from public.ledger_entries where wallet_id = v_wallet;
  if abs(v_avail - (1000 + 8.0000000000)) > 0.0001 then raise exception 'final available mismatch: %', v_avail; end if;
  if abs(v_locked) > 0.0000001 then raise exception 'final locked mismatch: %', v_locked; end if;
  if abs(v_ledger_sum - (v_avail - 0)) > 0.0001 then raise exception 'ledger/wallet mismatch: ledger %, wallet %', v_ledger_sum, v_avail; end if;

  raise notice 'staking RLS/money test passed';
end $$;

rollback;
