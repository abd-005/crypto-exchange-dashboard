-- Block E: security settings (audit trail, hashed API keys, MFA-aware withdrawals).
-- All sensitive actions run inside SECURITY DEFINER functions with a locked search_path.

-- Append-only audit trail. Clients read their own rows; only definer helpers may write.
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  actor_id uuid references auth.users on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_user_time on public.audit_logs (user_id, created_at desc);

revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;
alter table public.audit_logs enable row level security;
create policy "read own audit logs" on public.audit_logs
  for select to authenticated using ((select auth.uid()) = user_id);

create function public.block_audit_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_logs is append-only';
end $$;
create trigger audit_append_only before update or delete on public.audit_logs
  for each row execute function public.block_audit_change();

-- The only writer of audit_logs. Not callable by clients; RPCs call it explicitly.
create function public._audit(
  p_user uuid, p_actor uuid, p_action text, p_entity_type text,
  p_entity_id uuid default null, p_metadata jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null then return; end if;
  insert into public.audit_logs (user_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_user, coalesce(p_actor, p_user), p_action, p_entity_type, p_entity_id,
          coalesce(p_metadata, '{}'::jsonb));
end $$;
revoke execute on function public._audit(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;

-- API keys: only a prefix and a SHA-256 hex digest are stored. The plaintext is
-- returned by create_api_key exactly once and cannot be recovered afterwards.
create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{}',
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz
);
create index api_keys_user_time on public.api_keys (user_id, created_at desc);
create index api_keys_user_prefix on public.api_keys (user_id, key_prefix);

revoke all on public.api_keys from anon, authenticated;
grant select on public.api_keys to authenticated;
alter table public.api_keys enable row level security;
create policy "read own api keys" on public.api_keys
  for select to authenticated using ((select auth.uid()) = user_id);

-- True when the user has a verified TOTP factor (Supabase Auth MFA).
-- status/factor_type are enums in the auth schema; cast to text to stay version-proof.
create function public._security_mfa_enabled(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.mfa_factors f
    where f.user_id = p_user
      and f.factor_type::text = 'totp'
      and f.status::text = 'verified'
  );
$$;
revoke execute on function public._security_mfa_enabled(uuid) from public, anon, authenticated;

-- A verified MFA factor means sensitive RPCs must run on an aal2 JWT.
create function public._security_assert_aal2(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public._security_mfa_enabled(p_user)
     and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'two-factor authentication required for this action';
  end if;
end $$;
revoke execute on function public._security_assert_aal2(uuid) from public, anon, authenticated;

-- Create an API key. The plaintext key is returned once, never stored.
create function public.create_api_key(p_name text, p_scopes text[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_scopes text[] := coalesce(p_scopes, '{}'::text[]);
  v_key text;
  v_prefix text;
  v_hash text;
  v_id uuid := gen_random_uuid();
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_name = '' then raise exception 'API key name is required'; end if;
  if length(v_name) > 80 then raise exception 'API key name is too long'; end if;
  if coalesce(array_length(v_scopes, 1), 0) > 10 then raise exception 'too many scopes'; end if;
  perform public._security_assert_aal2(v_user);

  v_key := 'nexa_live_' || replace(gen_random_uuid()::text, '-', '')
                        || replace(gen_random_uuid()::text, '-', '');
  v_prefix := substring(v_key from 1 for 20);
  -- Built-in PostgreSQL sha256(bytea); no extension or service key needed.
  v_hash := encode(pg_catalog.sha256(pg_catalog.convert_to(v_key, 'UTF8')), 'hex');

  insert into public.api_keys (id, user_id, name, key_prefix, key_hash, scopes)
  values (v_id, v_user, v_name, v_prefix, v_hash, v_scopes);

  perform public._audit(v_user, v_user, 'api_key.created', 'api_key', v_id,
    jsonb_build_object('name', v_name, 'key_prefix', v_prefix, 'scopes', to_jsonb(v_scopes)));

  return jsonb_build_object(
    'status', 'ok', 'id', v_id, 'name', v_name,
    'key_prefix', v_prefix, 'key', v_key,
    'scopes', to_jsonb(v_scopes), 'created_at', now()
  );
end $$;
revoke execute on function public.create_api_key(text, text[]) from public, anon;
grant execute on function public.create_api_key(text, text[]) to authenticated;

-- Revoke an API key owned by the caller. Never deletes the audit trail.
create function public.revoke_api_key(p_key_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_name text;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  perform public._security_assert_aal2(v_user);

  perform 1 from public.api_keys
  where id = p_key_id and user_id = v_user and revoked_at is null for update;
  if not found then raise exception 'API key not found or already revoked'; end if;

  update public.api_keys set revoked_at = now()
  where id = p_key_id and user_id = v_user and revoked_at is null
  returning name into v_name;
  if not found then raise exception 'API key not found or already revoked'; end if;

  perform public._audit(v_user, v_user, 'api_key.revoked', 'api_key', p_key_id,
    jsonb_build_object('name', v_name));
  return true;
end $$;
revoke execute on function public.revoke_api_key(uuid) from public, anon;
grant execute on function public.revoke_api_key(uuid) to authenticated;

-- Withdrawals now require aal2 when the user has verified TOTP, and write an audit row.
-- Money logic (locks, truncation, ledger entries) is unchanged from 0007.
create or replace function public.request_withdrawal(p_symbol text, p_amount numeric, p_address text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_symbol text := upper(trim(p_symbol));
  v_amount numeric := trunc(p_amount, 10);
  v_wallet uuid;
  v_asset_id smallint;
  v_min numeric;
  v_fee numeric;
  v_balance numeric;
  v_ref uuid := gen_random_uuid();
  v_request_id uuid := gen_random_uuid();
  v_address text := trim(coalesce(p_address, ''));
begin
  if v_user is null then raise exception 'not signed in'; end if;
  perform public._security_assert_aal2(v_user);
  if v_amount is null or v_amount in ('NaN', 'Infinity', '-Infinity') or v_amount <= 0 then
    raise exception 'enter an amount above zero';
  end if;
  if v_address = '' then raise exception 'withdrawal address is required'; end if;

  select w.id, a.id, a.min_withdraw, a.withdraw_fee
  into v_wallet, v_asset_id, v_min, v_fee
  from public.wallets w join public.assets a on a.id = w.asset_id
  where w.user_id = v_user and w.wallet_type = 'spot' and a.symbol = v_symbol and a.is_active;
  if v_wallet is null then raise exception 'wallet not found'; end if;
  if v_amount < coalesce(v_min, 0) then raise exception 'amount is below minimum withdrawal'; end if;
  if v_amount <= coalesce(v_fee, 0) then raise exception 'amount must be greater than withdrawal fee'; end if;

  perform 1 from public.wallets where id = v_wallet for update;

  update public.wallets
  set available_balance = available_balance - v_amount,
      locked_balance = locked_balance + v_amount
  where id = v_wallet and available_balance >= v_amount
  returning available_balance into v_balance;
  if not found then raise exception 'not enough balance'; end if;

  insert into public.deposit_withdrawals (id, user_id, asset_id, kind, status, amount, address, network, tx_ref)
  values (v_request_id, v_user, v_asset_id, 'withdrawal', 'pending', v_amount, v_address, 'sandbox', v_ref::text);

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
  values (v_user, v_wallet, 'withdraw', -v_amount, v_amount, v_balance, v_ref);

  perform public._audit(v_user, v_user, 'withdrawal.requested', 'deposit_withdrawal', v_request_id,
    jsonb_build_object('symbol', v_symbol, 'amount', v_amount::text, 'address', v_address));

  return jsonb_build_object(
    'status', 'pending',
    'request_id', v_request_id,
    'symbol', v_symbol,
    'amount', v_amount,
    'fee', v_fee,
    'available_balance', v_balance
  );
end $$;
revoke execute on function public.request_withdrawal(text, numeric, text) from public, anon;
grant execute on function public.request_withdrawal(text, numeric, text) to authenticated;
