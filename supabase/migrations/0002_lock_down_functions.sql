-- Fixes Supabase security advisor warnings. The triggers keep working without these grants.
alter function public.block_ledger_change() set search_path = '';
revoke execute on function public.handle_new_user() from public, anon, authenticated;
