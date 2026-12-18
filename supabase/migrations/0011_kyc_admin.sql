-- 0011_kyc_admin.sql
-- KYC submissions + private storage bucket, market_pairs, admin RPCs.
-- Money/ledger rules preserved: NUMERIC(28,10), atomic, FOR UPDATE, append-only ledger.
-- Does NOT rewrite request_withdrawal (Block E owns it).

-- ---------- helpers ----------
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------- market pairs (data, not hard-coded) ----------
create table if not exists public.market_pairs (
  id smallint generated always as identity primary key,
  base_symbol text not null references public.assets(symbol),
  quote_symbol text not null references public.assets(symbol),
  is_active boolean not null default true,
  sort_order smallint not null default 100,
  created_at timestamptz not null default now(),
  unique (base_symbol, quote_symbol),
  check (base_symbol <> quote_symbol)
);

insert into public.market_pairs (base_symbol, quote_symbol, sort_order)
values
  ('BTC', 'USDT', 1),
  ('ETH', 'USDT', 2),
  ('BNB', 'USDT', 3),
  ('SOL', 'USDT', 4),
  ('XRP', 'USDT', 5),
  ('ADA', 'USDT', 6),
  ('DOGE', 'USDT', 7),
  ('AVAX', 'USDT', 8),
  ('LINK', 'USDT', 9),
  ('DOT', 'USDT', 10)
on conflict (base_symbol, quote_symbol) do nothing;

revoke all on public.market_pairs from anon, authenticated;
grant select on public.market_pairs to anon, authenticated;
alter table public.market_pairs enable row level security;
create policy "anyone reads active market pairs" on public.market_pairs
  for select using (is_active = true);
create policy "admin reads all market pairs" on public.market_pairs
  for select to authenticated using (public.is_admin());

-- ---------- KYC submissions ----------
create table if not exists public.kyc_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  full_name text not null,
  date_of_birth date not null,
  country text not null,
  address_line1 text not null,
  address_city text not null,
  address_postal text not null,
  document_type text not null check (document_type in ('passport', 'national_id', 'drivers_license')),
  document_front_path text not null,
  document_back_path text,
  selfie_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_notes text,
  reviewed_by uuid references auth.users on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kyc_submissions_one_open_per_user unique (user_id)
);

create index if not exists kyc_submissions_status_created on public.kyc_submissions (status, created_at desc);

revoke all on public.kyc_submissions from anon, authenticated;
grant select, insert, update on public.kyc_submissions to authenticated;
alter table public.kyc_submissions enable row level security;

create policy "read own kyc submission" on public.kyc_submissions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "admin reads kyc submissions" on public.kyc_submissions
  for select to authenticated using (public.is_admin());
create policy "insert own kyc submission" on public.kyc_submissions
  for insert to authenticated with check ((select auth.uid()) = user_id);
-- owner may update only their own pending submission (resubmit flow kept simple: single row per user)
create policy "update own pending kyc submission" on public.kyc_submissions
  for update to authenticated
  using ((select auth.uid()) = user_id and status = 'pending')
  with check ((select auth.uid()) = user_id and status = 'pending');
create policy "admin updates kyc submission" on public.kyc_submissions
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- Private storage bucket for KYC docs ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'kyc-documents',
  'kyc-documents',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set public = false;

-- Storage RLS: owner-only read/write. Path convention: <user_id>/<filename>
drop policy if exists "kyc docs owner read" on storage.objects;
drop policy if exists "kyc docs owner insert" on storage.objects;
drop policy if exists "kyc docs owner update" on storage.objects;
drop policy if exists "kyc docs owner delete" on storage.objects;
drop policy if exists "kyc docs admin read" on storage.objects;

create policy "kyc docs owner read" on storage.objects
  for select to authenticated
  using (bucket_id = 'kyc-documents' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy "kyc docs owner insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'kyc-documents' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy "kyc docs owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'kyc-documents' and (storage.foldername(name))[1] = (select auth.uid()::text))
  with check (bucket_id = 'kyc-documents' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy "kyc docs owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'kyc-documents' and (storage.foldername(name))[1] = (select auth.uid()::text));
-- Admin can read docs for review (storage-level; also can use definer RPC for signed URLs if needed).
create policy "kyc docs admin read" on storage.objects
  for select to authenticated
  using (bucket_id = 'kyc-documents' and public.is_admin());

-- ---------- admin: KYC review RPC ----------
create or replace function public.admin_review_kyc(p_submission_id uuid, p_status text, p_notes text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := auth.uid();
  v_sub public.kyc_submissions;
  v_status text := lower(trim(coalesce(p_status, '')));
begin
  if v_admin is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  if v_status not in ('approved', 'rejected') then raise exception 'status must be approved or rejected'; end if;

  select * into v_sub from public.kyc_submissions where id = p_submission_id for update;
  if not found then raise exception 'kyc submission not found'; end if;
  if v_sub.status <> 'pending' then raise exception 'kyc submission already reviewed'; end if;

  update public.kyc_submissions
  set status = v_status,
      review_notes = nullif(trim(coalesce(p_notes, '')), ''),
      reviewed_by = v_admin,
      reviewed_at = now(),
      updated_at = now()
  where id = p_submission_id;

  update public.profiles
  set kyc_status = v_status,
      kyc_tier = case when v_status = 'approved' then greatest(kyc_tier, 2) else kyc_tier end
  where id = v_sub.user_id;

  return jsonb_build_object('status', 'ok', 'submission_id', p_submission_id, 'kyc_status', v_status);
end $$;

-- ---------- admin: list KYC queue ----------
create or replace function public.admin_list_kyc(p_status text default 'pending')
returns table (
  id uuid,
  user_id uuid,
  user_email text,
  full_name text,
  date_of_birth date,
  country text,
  address_line1 text,
  address_city text,
  address_postal text,
  document_type text,
  document_front_path text,
  document_back_path text,
  selfie_path text,
  status text,
  review_notes text,
  reviewed_at timestamptz,
  created_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query
  select
    k.id, k.user_id, u.email::text, k.full_name, k.date_of_birth, k.country,
    k.address_line1, k.address_city, k.address_postal, k.document_type,
    k.document_front_path, k.document_back_path, k.selfie_path,
    k.status, k.review_notes, k.reviewed_at, k.created_at
  from public.kyc_submissions k
  join auth.users u on u.id = k.user_id
  where p_status is null or p_status = '' or k.status = p_status
  order by k.created_at desc
  limit 200;
end $$;

-- ---------- admin: signed URL for KYC doc (owner/admin only via definer) ----------
create or replace function public.admin_kyc_document_url(p_path text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_path is null or trim(p_path) = '' then raise exception 'path required'; end if;
  -- return the path; client will create signed URL via storage using admin-readable policy
  return p_path;
end $$;

-- ---------- admin: withdrawal management ----------
-- Do not rewrite request_withdrawal. Add admin review/refund RPC.
-- Refund reverses the exact locked amount back to available, marks rejected, appends ledger entry. Atomic.
create or replace function public.admin_review_withdrawal(p_request_id uuid, p_status text, p_notes text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := auth.uid();
  v_req public.deposit_withdrawals;
  v_wallet uuid;
  v_balance numeric;
  v_status text := lower(trim(coalesce(p_status, '')));
  v_ref uuid;
begin
  if v_admin is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  if v_status not in ('completed', 'rejected') then raise exception 'status must be completed or rejected'; end if;

  select * into v_req
  from public.deposit_withdrawals
  where id = p_request_id and kind = 'withdrawal'
  for update;
  if not found then raise exception 'withdrawal request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'withdrawal already reviewed'; end if;

  select w.id into v_wallet
  from public.wallets w
  where w.user_id = v_req.user_id and w.asset_id = v_req.asset_id and w.wallet_type = 'spot'
  for update;
  if v_wallet is null then raise exception 'wallet not found'; end if;

  v_ref := coalesce(v_req.tx_ref::uuid, v_req.id);

  if v_status = 'completed' then
    -- funds were already locked at request time; completing releases locked amount (sent out)
    update public.wallets
      set locked_balance = locked_balance - v_req.amount
      where id = v_wallet and locked_balance >= v_req.amount
      returning available_balance into v_balance;
    if not found then raise exception 'locked balance mismatch'; end if;

    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
    values (v_req.user_id, v_wallet, 'withdraw', 0, -v_req.amount, v_balance, v_ref);

    update public.deposit_withdrawals
      set status = 'completed', updated_at = now()
      where id = p_request_id;
  else
    -- reject: refund locked -> available exactly
    update public.wallets
      set available_balance = available_balance + v_req.amount,
          locked_balance = locked_balance - v_req.amount
      where id = v_wallet and locked_balance >= v_req.amount
      returning available_balance into v_balance;
    if not found then raise exception 'locked balance mismatch'; end if;

    insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
    values (v_req.user_id, v_wallet, 'withdraw', v_req.amount, -v_req.amount, v_balance, v_ref);

    update public.deposit_withdrawals
      set status = 'rejected', updated_at = now()
      where id = p_request_id;
  end if;

  -- best-effort audit log (tolerant if audit_logs table missing in parallel-branch contexts)
  begin
    if to_regclass('public.audit_logs') is not null then
      execute 'insert into public.audit_logs (actor_id, action, target_type, target_id, details) values ($1,$2,$3,$4,$5)'
      using v_admin, 'withdrawal_review', 'deposit_withdrawals', p_request_id::text,
        jsonb_build_object('status', v_status, 'notes', nullif(trim(coalesce(p_notes,'')),''), 'amount', v_req.amount, 'user_id', v_req.user_id);
    end if;
  exception when others then
    -- do not block money movement if audit logging shape differs
    null;
  end;

  return jsonb_build_object('status', 'ok', 'request_id', p_request_id, 'withdrawal_status', v_status, 'available_balance', v_balance);
end $$;

create or replace function public.admin_list_withdrawals(p_status text default 'pending')
returns table (
  id uuid,
  user_id uuid,
  user_email text,
  symbol text,
  amount numeric,
  address text,
  network text,
  status text,
  tx_ref text,
  created_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query
  select d.id, d.user_id, u.email::text, a.symbol, d.amount, d.address, d.network, d.status, d.tx_ref, d.created_at
  from public.deposit_withdrawals d
  join auth.users u on u.id = d.user_id
  join public.assets a on a.id = d.asset_id
  where d.kind = 'withdrawal'
    and (p_status is null or p_status = '' or d.status = p_status)
  order by d.created_at desc
  limit 200;
end $$;

-- ---------- admin: asset / pool / pair config ----------
create or replace function public.admin_list_assets()
returns table (
  id smallint,
  symbol text,
  name text,
  decimals smallint,
  min_withdraw numeric,
  withdraw_fee numeric,
  is_active boolean
)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query select a.id, a.symbol, a.name, a.decimals, a.min_withdraw, a.withdraw_fee, a.is_active
  from public.assets a order by a.id;
end $$;

create or replace function public.admin_upsert_asset(
  p_symbol text,
  p_name text,
  p_decimals smallint default 8,
  p_min_withdraw numeric default 0,
  p_withdraw_fee numeric default 0,
  p_is_active boolean default true
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_symbol text := upper(trim(coalesce(p_symbol,'')));
  v_id smallint;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  if v_symbol = '' then raise exception 'symbol required'; end if;
  if p_name is null or trim(p_name) = '' then raise exception 'name required'; end if;
  if coalesce(p_decimals,0) < 0 or coalesce(p_decimals,0) > 18 then raise exception 'invalid decimals'; end if;
  if coalesce(p_min_withdraw,0) < 0 then raise exception 'min_withdraw must be >= 0'; end if;
  if coalesce(p_withdraw_fee,0) < 0 then raise exception 'withdraw_fee must be >= 0'; end if;

  insert into public.assets (symbol, name, decimals, min_withdraw, withdraw_fee, is_active)
  values (v_symbol, trim(p_name), p_decimals, trunc(p_min_withdraw,10), trunc(p_withdraw_fee,10), coalesce(p_is_active,true))
  on conflict (symbol) do update
    set name = excluded.name,
        decimals = excluded.decimals,
        min_withdraw = excluded.min_withdraw,
        withdraw_fee = excluded.withdraw_fee,
        is_active = excluded.is_active
  returning id into v_id;

  -- ensure existing users get a spot wallet for newly activated asset
  insert into public.wallets (user_id, asset_id)
  select p.id, v_id from public.profiles p
  on conflict (user_id, asset_id, wallet_type) do nothing;

  return jsonb_build_object('status','ok','asset_id',v_id,'symbol',v_symbol);
end $$;

create or replace function public.admin_list_pools()
returns table (
  id uuid,
  symbol text,
  name text,
  apy numeric,
  min_stake numeric,
  is_active boolean
)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query
  select p.id, a.symbol, p.name, p.apy, p.min_stake, p.is_active
  from public.staking_pools p join public.assets a on a.id = p.asset_id
  order by p.created_at desc;
end $$;

create or replace function public.admin_upsert_pool(
  p_id uuid,
  p_symbol text,
  p_name text,
  p_apy numeric,
  p_min_stake numeric,
  p_is_active boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_asset_id smallint;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  select id into v_asset_id from public.assets where symbol = upper(trim(coalesce(p_symbol,''))) and is_active;
  if v_asset_id is null then raise exception 'asset not found/active'; end if;
  if p_name is null or trim(p_name) = '' then raise exception 'name required'; end if;
  if p_apy is null or p_apy <= 0 or p_apy > 1000 then raise exception 'apy out of range'; end if;
  if coalesce(p_min_stake,0) < 0 then raise exception 'min_stake must be >= 0'; end if;

  if p_id is null then
    insert into public.staking_pools (asset_id, name, apy, min_stake, is_active)
    values (v_asset_id, trim(p_name), p_apy, trunc(p_min_stake,10), coalesce(p_is_active,true))
    returning id into v_id;
  else
    update public.staking_pools
      set asset_id = v_asset_id, name = trim(p_name), apy = p_apy, min_stake = trunc(p_min_stake,10), is_active = coalesce(p_is_active,true)
      where id = p_id
      returning id into v_id;
    if v_id is null then raise exception 'pool not found'; end if;
  end if;
  return jsonb_build_object('status','ok','pool_id',v_id);
end $$;

create or replace function public.admin_list_pairs()
returns table (
  id smallint,
  base_symbol text,
  quote_symbol text,
  is_active boolean,
  sort_order smallint
)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query select m.id, m.base_symbol, m.quote_symbol, m.is_active, m.sort_order
    from public.market_pairs m order by m.sort_order, m.id;
end $$;

create or replace function public.admin_upsert_pair(
  p_base_symbol text,
  p_quote_symbol text,
  p_is_active boolean,
  p_sort_order smallint default 100
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id smallint;
  v_base text := upper(trim(coalesce(p_base_symbol,'')));
  v_quote text := upper(trim(coalesce(p_quote_symbol,'')));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;
  if v_base = '' or v_quote = '' then raise exception 'symbols required'; end if;

  insert into public.market_pairs (base_symbol, quote_symbol, is_active, sort_order)
  values (v_base, v_quote, coalesce(p_is_active,true), coalesce(p_sort_order,100))
  on conflict (base_symbol, quote_symbol) do update
    set is_active = excluded.is_active, sort_order = excluded.sort_order
  returning id into v_id;
  return jsonb_build_object('status','ok','pair_id',v_id);
end $$;

-- ---------- admin: audit log viewer (tolerant if audit_logs absent) ----------
create or replace function public.admin_list_audit_logs(p_limit integer default 100)
returns table (
  id bigint,
  actor_id uuid,
  actor_email text,
  action text,
  target_type text,
  target_id text,
  details jsonb,
  created_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_admin() then raise exception 'admin only'; end if;

  if to_regclass('public.audit_logs') is null then
    return;
  end if;

  return query execute format($q$
    select
      l.id,
      l.actor_id,
      u.email::text as actor_email,
      l.action::text,
      coalesce(l.target_type::text, '') as target_type,
      coalesce(l.target_id::text, '') as target_id,
      coalesce(l.details, '{}'::jsonb) as details,
      l.created_at
    from public.audit_logs l
    left join auth.users u on u.id = l.actor_id
    order by l.created_at desc
    limit %s
  $q$, greatest(1, least(coalesce(p_limit,100), 500)));
end $$;

-- ---------- grants ----------
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke execute on function public.admin_review_kyc(uuid, text, text) from public, anon;
revoke execute on function public.admin_list_kyc(text) from public, anon;
revoke execute on function public.admin_kyc_document_url(text) from public, anon;
revoke execute on function public.admin_review_withdrawal(uuid, text, text) from public, anon;
revoke execute on function public.admin_list_withdrawals(text) from public, anon;
revoke execute on function public.admin_list_assets() from public, anon;
revoke execute on function public.admin_upsert_asset(text, text, smallint, numeric, numeric, boolean) from public, anon;
revoke execute on function public.admin_list_pools() from public, anon;
revoke execute on function public.admin_upsert_pool(uuid, text, text, numeric, numeric, boolean) from public, anon;
revoke execute on function public.admin_list_pairs() from public, anon;
revoke execute on function public.admin_upsert_pair(text, text, boolean, smallint) from public, anon;
revoke execute on function public.admin_list_audit_logs(integer) from public, anon;

grant execute on function public.admin_review_kyc(uuid, text, text) to authenticated;
grant execute on function public.admin_list_kyc(text) to authenticated;
grant execute on function public.admin_kyc_document_url(text) to authenticated;
grant execute on function public.admin_review_withdrawal(uuid, text, text) to authenticated;
grant execute on function public.admin_list_withdrawals(text) to authenticated;
grant execute on function public.admin_list_assets() to authenticated;
grant execute on function public.admin_upsert_asset(text, text, smallint, numeric, numeric, boolean) to authenticated;
grant execute on function public.admin_list_pools() to authenticated;
grant execute on function public.admin_upsert_pool(uuid, text, text, numeric, numeric, boolean) to authenticated;
grant execute on function public.admin_list_pairs() to authenticated;
grant execute on function public.admin_upsert_pair(text, text, boolean, smallint) to authenticated;
grant execute on function public.admin_list_audit_logs(integer) to authenticated;
