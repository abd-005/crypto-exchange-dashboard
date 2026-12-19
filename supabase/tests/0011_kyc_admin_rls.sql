-- 0011_kyc_admin_rls.sql
-- Rolled-back RLS/behavior checks for KYC + admin-only surfaces.
-- Run after 0011_kyc_admin.sql in a disposable DB. Everything rolls back.

begin;

do $$
declare
  v_user1 uuid := gen_random_uuid();
  v_user2 uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_asset_id smallint;
  v_wallet2 uuid;
  v_req_id uuid := gen_random_uuid();
  v_ref uuid := gen_random_uuid();
  v_rows int;
  v_status text;
begin
  -- Setup runs as the table owner so RLS does not block fixtures.
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, role, aud, instance_id, created_at, updated_at)
  values
    (v_user1, 'kyc1@nexa.test', 'x', now(), '{}'::jsonb, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', now(), now()),
    (v_user2, 'kyc2@nexa.test', 'x', now(), '{}'::jsonb, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', now(), now()),
    (v_admin, 'admin@nexa.test', 'x', now(), '{}'::jsonb, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', now(), now());

  update public.profiles set role = 'admin', kyc_status = 'approved' where id = v_admin;

  select id into v_asset_id from public.assets where symbol = 'USDT';
  select id into v_wallet2 from public.wallets where user_id = v_user2 and asset_id = v_asset_id and wallet_type = 'spot';

  -- Seed a pending withdrawal owned by user2 for admin/non-admin visibility checks.
  update public.wallets set available_balance = 100, locked_balance = 10 where id = v_wallet2;
  insert into public.deposit_withdrawals (id, user_id, asset_id, kind, status, amount, address, network, tx_ref)
  values (v_req_id, v_user2, v_asset_id, 'withdrawal', 'pending', 10, 'addr_test', 'sandbox', v_ref::text);

  insert into public.kyc_submissions (user_id, full_name, date_of_birth, country, address_line1, address_city, address_postal, document_type, document_front_path, status)
  values (v_user1, 'User One', '1990-01-01', 'US', '1 Main', 'NYC', '10001', 'passport', v_user1::text || '/front.png', 'pending');

  -- Seed a KYC document owned by user1.
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('kyc-documents', v_user1::text || '/front.png', v_user1, '{"mimetype":"image/png"}'::jsonb);

  -- Now act as authenticated clients.
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_user1::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user1::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;

  -- Owner can read own submission.
  select count(*) into v_rows from public.kyc_submissions where user_id = v_user1;
  if v_rows <> 1 then raise exception 'owner should read own kyc submission'; end if;

  -- Non-admin cannot read another user's KYC submission.
  perform set_config('request.jwt.claim.sub', v_user2::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user2::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  select count(*) into v_rows from public.kyc_submissions where user_id = v_user1;
  if v_rows <> 0 then raise exception 'non-admin must not read other users kyc submissions'; end if;

  -- Non-admin cannot read admin-only RPC data.
  begin
    perform * from public.admin_list_withdrawals('pending');
    raise exception 'non-admin should not list withdrawals';
  exception when others then
    if SQLERRM = 'non-admin should not list withdrawals' then raise; end if;
    if SQLERRM not like '%admin only%' then raise; end if;
  end;
  begin
    perform * from public.admin_list_kyc('pending');
    raise exception 'non-admin should not list kyc queue';
  exception when others then
    if SQLERRM = 'non-admin should not list kyc queue' then raise; end if;
    if SQLERRM not like '%admin only%' then raise; end if;
  end;
  begin
    perform public.admin_review_withdrawal(v_req_id, 'rejected', 'nope');
    raise exception 'non-admin should not review withdrawal';
  exception when others then
    if SQLERRM = 'non-admin should not review withdrawal' then raise; end if;
    if SQLERRM not like '%admin only%' then raise; end if;
  end;

  -- Non-owner/non-admin cannot read user1's KYC document.
  select count(*) into v_rows from storage.objects
  where bucket_id = 'kyc-documents' and name = v_user1::text || '/front.png';
  if v_rows <> 0 then raise exception 'non-owner must not read other users kyc docs'; end if;

  -- Admin can read the KYC queue, the document, and approve the submission.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  select count(*) into v_rows from public.admin_list_kyc('pending');
  if v_rows < 1 then raise exception 'admin should read kyc queue'; end if;
  select count(*) into v_rows from storage.objects
  where bucket_id = 'kyc-documents' and name = v_user1::text || '/front.png';
  if v_rows <> 1 then raise exception 'admin should read kyc docs'; end if;

  perform public.admin_review_kyc((select id from public.kyc_submissions where user_id = v_user1), 'approved', 'ok');
  select status into v_status from public.kyc_submissions where user_id = v_user1;
  if v_status <> 'approved' then raise exception 'admin approval failed'; end if;

  -- Admin can reject the withdrawal and refund must happen (locked -> available).
  perform public.admin_review_withdrawal(v_req_id, 'rejected', 'bad address');

  -- Assertions on another user's wallet/ledger need owner rights (RLS is user-scoped).
  reset role;
  select status into v_status from public.deposit_withdrawals where id = v_req_id;
  if v_status <> 'rejected' then raise exception 'withdrawal reject failed'; end if;
  perform 1 from public.wallets where id = v_wallet2 and available_balance = 110 and locked_balance = 0;
  if not found then raise exception 'withdrawal refund accounting wrong'; end if;
  perform 1 from public.ledger_entries where ref_id = v_ref and entry_type = 'withdraw' and delta_available = 10 and delta_locked = -10;
  if not found then raise exception 'withdrawal refund ledger entry missing'; end if;

  raise notice '0011 KYC/admin RLS test passed';
end $$;

rollback;
