-- Earn / staking. Rewards are computed in the database from elapsed time.
-- Money moves: stake locks principal in spot wallet; claim mints reward; unstake unlocks principal + pending reward.

create table public.staking_pools (
  id uuid primary key default gen_random_uuid(),
  asset_id smallint not null references public.assets,
  name text not null,
  apy numeric(10,4) not null check (apy > 0 and apy <= 1000),
  min_stake numeric(28,10) not null default 0 check (min_stake >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (asset_id, name)
);

create table public.user_stakes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  pool_id uuid not null references public.staking_pools on delete restrict,
  principal numeric(28,10) not null check (principal > 0),
  reward_claimed numeric(28,10) not null default 0 check (reward_claimed >= 0),
  last_reward_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unstaked_at timestamptz,
  status text not null default 'active' check (status in ('active', 'unstaked')),
  check ((status = 'active' and unstaked_at is null) or (status = 'unstaked' and unstaked_at is not null))
);
create index user_stakes_user_status on public.user_stakes (user_id, status, created_at desc);

insert into public.staking_pools (asset_id, name, apy, min_stake)
select a.id, v.name, v.apy, v.min_stake
from (values
  ('USDT', 'USDT Flexible', 8.0000, 10),
  ('BTC',  'BTC Flexible',  3.5000, 0.0001),
  ('ETH',  'ETH Flexible',  5.0000, 0.001),
  ('SOL',  'SOL Flexible',  7.2000, 0.01)
) as v(symbol, name, apy, min_stake)
join public.assets a on a.symbol = v.symbol and a.is_active;

revoke all on public.staking_pools, public.user_stakes from anon, authenticated;
grant select on public.staking_pools, public.user_stakes to authenticated;
alter table public.staking_pools enable row level security;
alter table public.user_stakes enable row level security;

create policy "anyone signed in reads active pools" on public.staking_pools
  for select to authenticated using (is_active);
create policy "read own stakes" on public.user_stakes
  for select to authenticated using ((select auth.uid()) = user_id);

create function public._pending_stake_reward(p_principal numeric, p_apy numeric, p_from timestamptz, p_to timestamptz)
returns numeric
language sql immutable set search_path = '' as $$
  select greatest(trunc(p_principal * p_apy / 100 * extract(epoch from (p_to - p_from)) / 31536000, 10), 0);
$$;
revoke execute on function public._pending_stake_reward(numeric, numeric, timestamptz, timestamptz) from public, anon, authenticated;

create function public.stake(p_pool_id uuid, p_amount numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_amount numeric := trunc(p_amount, 10);
  v_pool record;
  v_wallet uuid;
  v_balance numeric;
  v_stake_id uuid := gen_random_uuid();
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if v_amount is null or v_amount in ('NaN', 'Infinity', '-Infinity') or v_amount <= 0 then
    raise exception 'enter an amount above zero';
  end if;

  select p.id, p.asset_id, p.min_stake, a.symbol
    into v_pool
    from public.staking_pools p join public.assets a on a.id = p.asset_id
    where p.id = p_pool_id and p.is_active and a.is_active;
  if not found then raise exception 'staking pool not found'; end if;
  if v_amount < v_pool.min_stake then raise exception 'amount is below minimum stake'; end if;

  select w.id into v_wallet
    from public.wallets w
    where w.user_id = v_user and w.asset_id = v_pool.asset_id and w.wallet_type = 'spot'
    for update;
  if v_wallet is null then raise exception 'wallet not found'; end if;

  update public.wallets
    set available_balance = available_balance - v_amount,
        locked_balance = locked_balance + v_amount
    where id = v_wallet and available_balance >= v_amount
    returning available_balance into v_balance;
  if not found then raise exception 'not enough balance'; end if;

  insert into public.user_stakes (id, user_id, pool_id, principal, last_reward_at)
  values (v_stake_id, v_user, p_pool_id, v_amount, now());

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
  values (v_user, v_wallet, 'stake', -v_amount, v_amount, v_balance, v_stake_id);

  return v_stake_id;
end $$;

create function public.claim_reward(p_stake_id uuid) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_stake record;
  v_reward numeric;
  v_wallet uuid;
  v_balance numeric;
begin
  if v_user is null then raise exception 'not signed in'; end if;

  select s.id, s.user_id, s.pool_id, s.principal, s.last_reward_at, s.status, p.apy, p.asset_id
    into v_stake
    from public.user_stakes s join public.staking_pools p on p.id = s.pool_id
    where s.id = p_stake_id and s.user_id = v_user
    for update of s;
  if not found then raise exception 'stake not found'; end if;
  if v_stake.status <> 'active' then raise exception 'stake is not active'; end if;

  v_reward := public._pending_stake_reward(v_stake.principal, v_stake.apy, v_stake.last_reward_at, now());
  if v_reward <= 0 then raise exception 'no reward to claim yet'; end if;

  select w.id into v_wallet
    from public.wallets w
    where w.user_id = v_user and w.asset_id = v_stake.asset_id and w.wallet_type = 'spot'
    for update;
  if v_wallet is null then raise exception 'wallet not found'; end if;

  update public.wallets
    set available_balance = available_balance + v_reward
    where id = v_wallet
    returning available_balance into v_balance;

  update public.user_stakes
    set reward_claimed = reward_claimed + v_reward,
        last_reward_at = now()
    where id = v_stake.id;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, balance_after, ref_id)
  values (v_user, v_wallet, 'stake', v_reward, v_balance, v_stake.id);

  return v_reward;
end $$;

create function public.unstake(p_stake_id uuid) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_stake record;
  v_reward numeric;
  v_wallet uuid;
  v_balance numeric;
begin
  if v_user is null then raise exception 'not signed in'; end if;

  select s.id, s.user_id, s.pool_id, s.principal, s.last_reward_at, s.status, p.apy, p.asset_id
    into v_stake
    from public.user_stakes s join public.staking_pools p on p.id = s.pool_id
    where s.id = p_stake_id and s.user_id = v_user
    for update of s;
  if not found then raise exception 'stake not found'; end if;
  if v_stake.status <> 'active' then raise exception 'stake is not active'; end if;

  v_reward := public._pending_stake_reward(v_stake.principal, v_stake.apy, v_stake.last_reward_at, now());

  select w.id into v_wallet
    from public.wallets w
    where w.user_id = v_user and w.asset_id = v_stake.asset_id and w.wallet_type = 'spot'
    for update;
  if v_wallet is null then raise exception 'wallet not found'; end if;

  update public.wallets
    set available_balance = available_balance + v_stake.principal + v_reward,
        locked_balance = locked_balance - v_stake.principal
    where id = v_wallet and locked_balance >= v_stake.principal
    returning available_balance into v_balance;
  if not found then raise exception 'locked balance mismatch'; end if;

  update public.user_stakes
    set reward_claimed = reward_claimed + v_reward,
        last_reward_at = now(),
        status = 'unstaked',
        unstaked_at = now()
    where id = v_stake.id;

  insert into public.ledger_entries (user_id, wallet_id, entry_type, delta_available, delta_locked, balance_after, ref_id)
  values (v_user, v_wallet, 'stake', v_stake.principal + v_reward, -v_stake.principal, v_balance, v_stake.id);

  return v_reward;
end $$;

revoke execute on function public.stake(uuid, numeric) from public, anon;
revoke execute on function public.claim_reward(uuid) from public, anon;
revoke execute on function public.unstake(uuid) from public, anon;
grant execute on function public.stake(uuid, numeric) to authenticated;
grant execute on function public.claim_reward(uuid) to authenticated;
grant execute on function public.unstake(uuid) to authenticated;
