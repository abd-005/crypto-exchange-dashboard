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
  v_rows int;
  v_status text;
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, role, aud, instance_id, created_at, updated_at)
  values
    (v_user1, 'kyc1@nexa.test', 'x', now(), '{}'::jsonb, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', now(), now()),
    (v_user2, 'kyc2@nexa.test', 'x', now(), '{}'::jsonb, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', now(), now()),
    (v_admin, 'admin@nexa.test', 'x', now(), '{}'::jsonb, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', now(), now());

  update public.profiles set role = 'admin', kyc_status = 'approved' where id = v_admin;

  select id into v_asset_id from public.assets where symbol = 'USDT';
  select id into v_wallet2 from public.wallets where user_id = v_user2 and asset_id = v_asset_id and wallet_type = 'spot';

  -- seed a pending withdrawal owned by user2 for admin/non-admin visibility checks
  update public.wallets set available_balance = 100, locked_balance = 10 where id = v_wallet2;
  insert into public.deposit_withdrawals (id, user_id, asset_id, kind, status, amount, address, network, tx_ref)
  values (v_req_id, v_user2, v_asset_id, 'withdrawal', 'pending', 10, 'addr_test', 'sandbox', gen_random_uuid()::text);

  -- user1 inserts own KYC submission
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_user1::text, true);
  insert into public.kyc_submissions (user_id, full_name, date_of_birth, country, address_line1, address_city, address_postal, document_type, document_front_path, status)
  values (v_user1, 'User One', '1990-01-01', 'US', '1 Main', 'NYC', '10001', 'passport', v_user1::text || '/front.png', 'pending');

  -- owner can read own submission
  select count(*) into v_rows from public.kyc_submissions where user_id = v_user1;
  if v_rows <> 1 then raise exception 'owner should read own kyc submission'; end if;

  -- non-admin cannot read other user's kyc submission
  perform set_config('request.jwt.claim.sub', v_user2::text, true);
  select count(*) into v_rows from public.kyc_submissions where user_id = v_user1;
  if v_rows <> 0 then raise exception 'non-admin must not read other users kyc submissions'; end if;

  -- non-admin cannot read admin-only withdrawal queue RPC data
  begin
    perform * from public.admin_list_withdrawals('pending');
    raise exception 'non-admin should not list withdrawals';
  exception when others then
    if SQLERRM not like '%admin only%' then raise; end if;
  end;

  -- non-admin cannot read admin KYC queue
  begin
    perform * from public.admin_list_kyc('pending');
    raise exception 'non-admin should not list kyc queue';
  exception when others then
    if SQLERRM not like '%admin only%' then raise; end if;
  end;

  -- non-admin cannot review withdrawal
  begin
    perform public.admin_review_withdrawal(v_req_id, 'rejected', 'nope');
    raise exception 'non-admin should not review withdrawal';
  exception when others then
    if SQLERRM not like '%admin only%' then raise; end if;
  end;

  -- storage owner-only policy check (direct table-level RLS simulation)
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('kyc-documents', v_user1::text || '/front.png', v_user1, '{"mimetype":"image/png"}'::jsonb);
  select count(*) into v_rows from storage.objects where bucket_id = 'kyc-documents' and name = v_user1::text || '/front.png';
  if v_rows <> 0 then raise exception 'non-owner/non-admin must not read other users kyc docs'; end if;

  -- admin can read KYC queue and approve
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select count(*) into v_rows from public.admin_list_kyc('pending');
  if v_rows < 1 then raise exception 'admin should read kyc queue'; end if;

  perform public.admin_review_kyc((select id from public.kyc_submissions where user_id = v_user1), 'approved', 'ok');
  select status into v_status from public.kyc_submissions where user_id = v_user1;
  if v_status <> 'approved' then raise exception 'admin approval failed'; end if;

  -- admin can reject withdrawal and refund must happen (locked -> available)
  perform public.admin_review_withdrawal(v_req_id, 'rejected', 'bad address');
  select status into v_status from public.deposit_withdrawals where id = v_req_id;
  if v_status <> 'rejected' then raise exception 'withdrawal reject failed'; end if;
  perform 1 from public.wallets where id = v_wallet2 and available_balance = 110 and locked_balance = 0;
  if not found then raise exception 'withdrawal refund accounting wrong'; end if;
  perform 1 from public.ledger_entries where ref_id = v_req_id and entry_type = 'withdraw' and delta_available = 10 and delta_locked = -10;
  if not found then raise exception 'withdrawal refund ledger entry missing'; end if;
end $$;

rollback;
