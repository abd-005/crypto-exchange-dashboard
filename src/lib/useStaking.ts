"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type StakePool = { id: string; symbol: string; name: string; apy: number; min_stake: string };
export type UserStake = {
  id: string; pool_id: string; symbol: string; name: string; apy: number;
  principal: string; reward_claimed: string; last_reward_at: string; created_at: string; status: string;
};

type PoolRow = { id: string; name: string; apy: number | string; min_stake: string; assets: { symbol: string } };
type StakeRow = {
  id: string; pool_id: string; principal: string; reward_claimed: string; last_reward_at: string; created_at: string; status: string;
  staking_pools: { name: string; apy: number | string; assets: { symbol: string } };
};

export function pendingReward(principal: string, apy: number, lastRewardAt: string, nowMs: number) {
  const elapsed = Math.max((nowMs - new Date(lastRewardAt).getTime()) / 1000, 0);
  return Number(principal) * (Number(apy) / 100) * (elapsed / 31536000);
}

export function useStaking() {
  const [state, setState] = useState<"loading" | "signed-out" | "ready" | "error">("loading");
  const [pools, setPools] = useState<StakePool[]>([]);
  const [stakes, setStakes] = useState<UserStake[]>([]);

  const reload = useCallback(async () => {
    const client = supabase();
    if (!client) return setState("signed-out");
    const { data: auth } = await client.auth.getSession();
    if (!auth.session) return setState("signed-out");

    const [p, s] = await Promise.all([
      client.from("staking_pools").select("id, name, apy, min_stake, assets(symbol)").eq("is_active", true).order("id"),
      client.from("user_stakes").select("id, pool_id, principal, reward_claimed, last_reward_at, created_at, status, staking_pools(name, apy, assets(symbol))").order("created_at", { ascending: false }),
    ]);
    if (p.error || s.error) return setState("error");
    setPools((p.data as unknown as PoolRow[]).map((r) => ({ id: r.id, symbol: r.assets.symbol, name: r.name, apy: Number(r.apy), min_stake: r.min_stake })));
    setStakes((s.data as unknown as StakeRow[]).map((r) => ({
      id: r.id, pool_id: r.pool_id, symbol: r.staking_pools.assets.symbol, name: r.staking_pools.name, apy: Number(r.staking_pools.apy),
      principal: r.principal, reward_claimed: r.reward_claimed, last_reward_at: r.last_reward_at, created_at: r.created_at, status: r.status,
    })));
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request returns
    reload();
  }, [reload]);
  return { state, pools, stakes, reload };
}
