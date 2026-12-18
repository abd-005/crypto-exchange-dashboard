-- Core RLS checks for 0001 (profiles, assets, wallets, ledger). ROLLED BACK.
-- Focus: profile preference columns used by the display switch, plus append-only ledger.
-- Money-path/transfer/withdraw behaviour is covered in 0007; do not duplicate it here.
begin;

do $$
declare
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_profile uuid;
  v_wallet uuid;
  v_asset smallint;
  v_rows int;
  v_denied boolean := false;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values
    (v_u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'core-rls-u1@test.local', 'x', now(), '{}'::jsonb, now(), now()),
    (v_u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'core-rls-u2@test.local', 'x', now(), '{}'::jsonb, now(), now());

  select id into v_profile from public.profiles where id = v_u1;
  select id into v_asset from public.assets where symbol = 'USDT';
  select id into v_wallet from public.wallets where user_id = v_u1 and asset_id = v_asset and wallet_type = 'spot';
  if v_profile is null or v_wallet is null then raise exception 'signup trigger did not create profile/wallet'; end if;

  -- Public reference data is readable by everyone.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  set local role anon;
  select count(*) into v_rows from public.assets where symbol = 'USDT';
  if v_rows <> 1 then raise exception 'anon cannot read assets'; end if;

  -- As user 1: own rows visible, other user's profile invisible.
  perform set_config('request.jwt.claim.sub', v_u1::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  select count(*) into v_rows from public.profiles where id = v_u1;
  if v_rows <> 1 then raise exception 'read own profile failed'; end if;
  select count(*) into v_rows from public.wallets where id = v_wallet;
  if v_rows <> 1 then raise exception 'read own wallet failed'; end if;
  select count(*) into v_rows from public.profiles where id = v_u2;
  if v_rows <> 0 then raise exception 'cross-user profile read leaked'; end if;

  -- Preference columns are writable by the owner (no new migration required).
  update public.profiles set preferred_fiat = 'EUR', dashboard_layout = 'wide' where id = v_u1;
  select count(*) into v_rows from public.profiles where id = v_u1 and preferred_fiat = 'EUR' and dashboard_layout = 'wide';
  if v_rows <> 1 then raise exception 'profile preference update failed'; end if;

  -- Privilege and RLS both block role escalation / writing someone else's profile.
  begin
    update public.profiles set role = 'admin' where id = v_u1;
  exception when others then
    v_denied := true;
  end;
  if not v_denied then raise exception 'authenticated user could change own role'; end if;

  v_denied := false;
  begin
    update public.profiles set preferred_fiat = 'BDT' where id = v_u2;
  exception when others then
    null; -- RLS makes the row invisible, so this may affect 0 rows instead of erroring.
  end;
  reset role;
  select count(*) into v_rows from public.profiles where id = v_u2 and preferred_fiat = 'USD';
  if v_rows <> 1 then raise exception 'cross-user profile update affected row'; end if;

  -- Ledger is append-only even for the owner.
  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after)
    values (v_u1, v_wallet, 'deposit', 5, 5);
  set local role authenticated;
  v_denied := false;
  begin
    update public.ledger_entries set balance_after = 999 where user_id = v_u1;
  exception when others then
    v_denied := true;
  end;
  if not v_denied then raise exception 'ledger append-only trigger did not fire'; end if;

  reset role;
  raise notice '0001 core RLS test passed';
end $$;

rollback;
