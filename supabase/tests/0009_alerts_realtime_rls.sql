-- RLS test for 0009 alerts/notifications. Runs in a transaction and rolls back.
begin;

do $$
declare
  u1 uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  a_id uuid;
  n_id uuid;
  v_count int;
begin
  -- test users (trigger creates profile/wallets)
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values
    (u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'u1-alert@test.local', 'x', now(), '{}'::jsonb, now(), now()),
    (u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'u2-alert@test.local', 'x', now(), '{}'::jsonb, now(), now());

  -- seed one notification as system (via definer helper) for user1
  insert into public.notifications (user_id, kind, title, body) values (u1, 'system', 'hi', 'test') returning id into n_id;

  -- as user1
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  insert into public.price_alerts (user_id, symbol, condition, target_price)
    values (u1, 'BTC', 'above', 100) returning id into a_id;

  select count(*) into v_count from public.price_alerts where id = a_id;
  if v_count <> 1 then raise exception 'read own alert failed'; end if;

  select count(*) into v_count from public.notifications where id = n_id;
  if v_count <> 1 then raise exception 'read own notification failed'; end if;

  update public.notifications set read = true where id = n_id;
  select count(*) into v_count from public.notifications where id = n_id and read = true;
  if v_count <> 1 then raise exception 'mark own notification read failed'; end if;

  -- direct notification insert must be denied
  begin
    insert into public.notifications (user_id, kind, title, body) values (u1, 'system', 'x', 'y');
    raise exception 'direct notification insert should fail';
  exception when others then
    if sqlerrm = 'direct notification insert should fail' then raise; end if;
  end;

  -- direct alert update must be denied (no policy)
  begin
    update public.price_alerts set triggered = true where id = a_id;
    raise exception 'direct alert update should fail';
  exception when others then
    if sqlerrm = 'direct alert update should fail' then raise; end if;
  end;

  -- as user2: cannot see user1 rows
  perform set_config('request.jwt.claim.sub', u2::text, true);
  set local role authenticated;
  select count(*) into v_count from public.price_alerts where id = a_id;
  if v_count <> 0 then raise exception 'cross-user alert read should be denied'; end if;
  select count(*) into v_count from public.notifications where id = n_id;
  if v_count <> 0 then raise exception 'cross-user notification read should be denied'; end if;

  begin
    update public.notifications set read = false where id = n_id;
    -- RLS makes it invisible; update affects 0 rows, not error. verify it didn't change.
  end;
  reset role;
  select count(*) into v_count from public.notifications where id = n_id and read = true;
  if v_count <> 1 then raise exception 'cross-user notification update affected row'; end if;

  -- anon denied
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  set local role anon;
  begin
    select count(*) into v_count from public.price_alerts where id = a_id;
    if v_count <> 0 then raise exception 'anon alert read should be denied'; end if;
  exception when insufficient_privilege then
    null; -- anon has no read privilege; denial is expected
  end;
  begin
    select count(*) into v_count from public.notifications where id = n_id;
    if v_count <> 0 then raise exception 'anon notification read should be denied'; end if;
  exception when insufficient_privilege then
    null; -- anon has no read privilege; denial is expected
  end;

  -- ledger equals wallet sanity (relevant invariant)
  reset role;
  if exists (
    select 1 from public.wallets w
    left join (
      select wallet_id, coalesce(sum(delta_available),0) da, coalesce(sum(delta_locked),0) dl
      from public.ledger_entries group by wallet_id
    ) le on le.wallet_id = w.id
    where w.available_balance <> coalesce(le.da,0) or w.locked_balance <> coalesce(le.dl,0)
  ) then raise exception 'ledger/wallet mismatch'; end if;

  raise notice '0009 RLS test passed';
end $$;

rollback;
