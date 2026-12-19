-- RLS / security test for 0010. Runs in a transaction and rolls back.
-- Covers: API key hashing, key isolation, append-only audit, and 2FA enforcement on withdrawals.

begin;

do $$
declare
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_wallet uuid;
  v_key1 jsonb;
  v_key2 jsonb;
  v_id1 uuid;
  v_id2 uuid;
  v_count int;
  v_aal1_claims text;
  v_aal2_claims text;
begin
  -- Test users (trigger creates profile/wallets).
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values
    (v_u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-u1@test.local', 'x', now(), '{}'::jsonb, now(), now()),
    (v_u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-u2@test.local', 'x', now(), '{}'::jsonb, now(), now());

  select id into v_wallet from public.wallets
  where user_id = v_u1 and wallet_type = 'spot' and asset_id = (select id from public.assets where symbol = 'USDT');
  if v_wallet is null then raise exception 'fixture missing'; end if;
  update public.wallets set available_balance = 1000, locked_balance = 0 where id = v_wallet;
  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values (v_u1, v_wallet, 'deposit', 1000, 1000, gen_random_uuid());

  -- Only user 1 has a verified TOTP factor, so only user 1 needs aal2.
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
  values (gen_random_uuid(), v_u1, 'Test authenticator', 'totp', 'verified', now(), now());

  v_aal1_claims := jsonb_build_object('sub', v_u1::text, 'role', 'authenticated', 'aal', 'aal1')::text;
  v_aal2_claims := jsonb_build_object('sub', v_u1::text, 'role', 'authenticated', 'aal', 'aal2')::text;

  -- As user 1 with an aal2 session.
  perform set_config('request.jwt.claim.sub', v_u1::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', v_aal2_claims, true);
  set local role authenticated;

  v_key1 := public.create_api_key('u1 trading key', array['read', 'trade']::text[]);
  if v_key1 ->> 'key' is null or v_key1 ->> 'key_prefix' is null then raise exception 'key not returned once'; end if;
  if v_key1 ->> 'key_hash' is not null then raise exception 'plaintext hash must not be returned'; end if;
  v_id1 := (v_key1 ->> 'id')::uuid;

  -- Only the SHA-256 digest is stored, never the plaintext.
  select count(*) into v_count
  from public.api_keys
  where id = v_id1
    and key_hash = encode(pg_catalog.sha256(pg_catalog.convert_to(v_key1 ->> 'key', 'UTF8')), 'hex')
    and key_hash <> (v_key1 ->> 'key');
  if v_count <> 1 then raise exception 'api key hash mismatch'; end if;

  -- Every sensitive RPC writes an audit row.
  select count(*) into v_count from public.audit_logs
  where user_id = v_u1 and entity_id = v_id1 and action = 'api_key.created';
  if v_count <> 1 then raise exception 'missing api_key.created audit'; end if;

  select count(*) into v_count from public.api_keys where id = v_id1;
  if v_count <> 1 then raise exception 'read own key failed'; end if;

  -- Withdrawal succeeds with aal2 and logs an audit row.
  perform public.request_withdrawal('USDT', 10, 'nexa_test_address');
  select count(*) into v_count from public.audit_logs where user_id = v_u1 and action = 'withdrawal.requested';
  if v_count <> 1 then raise exception 'missing withdrawal audit'; end if;

  -- Downgrade to aal1: withdrawal is refused with a clear error.
  perform set_config('request.jwt.claims', v_aal1_claims, true);
  begin
    perform public.request_withdrawal('USDT', 5, 'nexa_test_address');
    raise exception 'withdrawal without 2FA should fail';
  exception when others then
    if sqlerrm = 'withdrawal without 2FA should fail' then raise; end if;
    if sqlerrm not like '%two-factor authentication required%' then raise exception 'unexpected aal error: %', sqlerrm; end if;
  end;

  -- API key creation/revocation also require aal2 when TOTP is verified.
  begin
    perform public.create_api_key('blocked key', array['read']::text[]);
    raise exception 'key creation without 2FA should fail';
  exception when others then
    if sqlerrm = 'key creation without 2FA should fail' then raise; end if;
    if sqlerrm not like '%two-factor authentication required%' then raise exception 'unexpected create aal error: %', sqlerrm; end if;
  end;
  begin
    perform public.revoke_api_key(v_id1);
    raise exception 'key revocation without 2FA should fail';
  exception when others then
    if sqlerrm = 'key revocation without 2FA should fail' then raise; end if;
    if sqlerrm not like '%two-factor authentication required%' then raise exception 'unexpected revoke aal error: %', sqlerrm; end if;
  end;

  -- Restore aal2 and revoke the key; the row stays for the audit trail.
  perform set_config('request.jwt.claims', v_aal2_claims, true);
  if not public.revoke_api_key(v_id1) then raise exception 'revoke failed'; end if;
  select count(*) into v_count from public.api_keys where id = v_id1 and revoked_at is not null;
  if v_count <> 1 then raise exception 'revoked key state mismatch'; end if;
  select count(*) into v_count from public.audit_logs where entity_id = v_id1 and action = 'api_key.revoked';
  if v_count <> 1 then raise exception 'missing api_key.revoked audit'; end if;

  -- As user 2 (no TOTP factor): can create a key but cannot see user 1's key or audit rows.
  perform set_config('request.jwt.claim.sub', v_u2::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_u2::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_key2 := public.create_api_key('u2 key', array['read']::text[]);
  v_id2 := (v_key2 ->> 'id')::uuid;

  select count(*) into v_count from public.api_keys where id = v_id2;
  if v_count <> 1 then raise exception 'u2 cannot read own key'; end if;
  select count(*) into v_count from public.api_keys where id = v_id1;
  if v_count <> 0 then raise exception 'cross-user key leak'; end if;
  select count(*) into v_count from public.audit_logs where user_id = v_u1;
  if v_count <> 0 then raise exception 'cross-user audit leak'; end if;

  begin
    perform public.revoke_api_key(v_id1);
    raise exception 'cross-user revoke should fail';
  exception when others then
    if sqlerrm = 'cross-user revoke should fail' then raise; end if;
    if sqlerrm not like '%not found or already revoked%' then raise exception 'unexpected revoke error: %', sqlerrm; end if;
  end;

  -- Direct writes to key/audit tables are denied by RLS/privileges.
  begin
    insert into public.api_keys (user_id, name, key_prefix, key_hash) values (v_u2, 'injected', 'nexa_live_x', 'fakehash');
    raise exception 'direct key insert should fail';
  exception when others then
    if sqlerrm = 'direct key insert should fail' then raise; end if;
  end;
  begin
    update public.api_keys set revoked_at = now() where id = v_id2;
    raise exception 'direct key update should fail';
  exception when others then
    if sqlerrm = 'direct key update should fail' then raise; end if;
  end;
  begin
    insert into public.audit_logs (user_id, actor_id, action, entity_type)
    values (v_u2, v_u2, 'forged', 'api_key');
    raise exception 'direct audit insert should fail';
  exception when others then
    if sqlerrm = 'direct audit insert should fail' then raise; end if;
  end;
  begin
    delete from public.audit_logs where user_id = v_u2;
    raise exception 'direct audit delete should fail';
  exception when others then
    if sqlerrm = 'direct audit delete should fail' then raise; end if;
  end;

  -- Anon sees nothing.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claims', '{}'::jsonb::text, true);
  set local role anon;
  begin
    select count(*) into v_count from public.api_keys;
    if v_count <> 0 then raise exception 'anon key leak'; end if;
    select count(*) into v_count from public.audit_logs;
    if v_count <> 0 then raise exception 'anon audit leak'; end if;
  exception when insufficient_privilege then
    null; -- no select privilege: denial is expected
  end;

  reset role;
  -- Audit rows cannot be rewritten even by the table owner.
  begin
    update public.audit_logs set action = 'forged' where user_id = v_u1;
    raise exception 'audit update should fail';
  exception when others then
    if sqlerrm = 'audit update should fail' then raise; end if;
    if sqlerrm not like '%append-only%' then raise exception 'unexpected audit trigger error: %', sqlerrm; end if;
  end;

  -- Ledger still matches the wallet after the aal2 withdrawal.
  select count(*) into v_count
  from public.wallets w
  left join (
    select wallet_id, coalesce(sum(delta_available), 0) da, coalesce(sum(delta_locked), 0) dl
    from public.ledger_entries group by wallet_id
  ) le on le.wallet_id = w.id
  where w.id = v_wallet and (w.available_balance <> coalesce(le.da, 0) or w.locked_balance <> coalesce(le.dl, 0));
  if v_count <> 0 then raise exception 'ledger/wallet mismatch'; end if;

  raise notice '0010 security/RLS test passed';
end $$;

rollback;
