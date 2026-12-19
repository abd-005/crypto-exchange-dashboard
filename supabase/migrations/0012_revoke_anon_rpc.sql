-- 0012_revoke_anon_rpc.sql
-- Hardening: the SECURITY DEFINER money RPCs must never be reachable by anon
-- through PostgREST. The functions also check auth.uid(), but the grant layer
-- is the first line of defence.
-- Idempotent: safe to re-run.

revoke execute on function public.ensure_deposit_address(text) from public, anon;
revoke execute on function public.transfer_funds(text, text, numeric) from public, anon;

grant execute on function public.ensure_deposit_address(text) to authenticated;
grant execute on function public.transfer_funds(text, text, numeric) to authenticated;
