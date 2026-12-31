-- Rollback-only integration check; use Supabase SQL Editor after both new migrations.
-- Auth records are synthetic and never sign in; no real account is deleted.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  gid text;
  solo text;
  code text;
  prior_code text;
  result jsonb;
begin
  if not public.lockstep_account_deletion_ready() then raise exception 'Deletion guard not ready'; end if;
  if has_function_privilege('authenticated','public.lockstep_account_deletion_ready()','EXECUTE')
    or has_function_privilege('anon','public.lockstep_account_deletion_ready()','EXECUTE')
    or not has_function_privilege('service_role','public.lockstep_account_deletion_ready()','EXECUTE')
  then raise exception 'Incorrect deletion guard grants'; end if;
  insert into auth.users(id, email, aud, role, created_at, updated_at) values
    (a, 'qa-' || a::text || '@example.invalid', 'authenticated','authenticated',now(),now()),
    (b, 'qa-' || b::text || '@example.invalid', 'authenticated','authenticated',now(),now()),
    (c, 'qa-' || c::text || '@example.invalid', 'authenticated','authenticated',now(),now());
  insert into public.users(id,name,unlock_policy) values
    (a::text,'QA deletion owner','{}'), (b::text,'QA survivor','{}'), (c::text,'QA outsider','{}');
  result := public.lockstep_create_group(a::text, 'QA deletion transfer');
  gid := result->>'id';
  code := result->>'invite_code';
  if public.lockstep_group_details(c::text,gid) is not null then raise exception 'Outsider obtained group details'; end if;
  perform public.lockstep_join_group(b::text,code,null);
  result := public.lockstep_group_details(b::text,gid);
  if result->>'invite_code' is distinct from code or result->>'role' <> 'member' then raise exception 'Member invitation missing'; end if;
  begin
    perform public.lockstep_rename_group(b::text,gid,'Unauthorized');
    raise exception 'Member could rename';
  exception when sqlstate 'PT403' then null;
  end;
  result := public.lockstep_rename_group(a::text,gid,'QA renamed group');
  if result->>'name' <> 'QA renamed group' then raise exception 'Rename failed'; end if;
  solo := public.lockstep_create_group(a::text,'QA solo deletion')->>'id';
  insert into public.steps(id,user_id,date,steps,source) values
    (gen_random_uuid()::text,a::text,current_date,1000,'healthkit'),
    (gen_random_uuid()::text,b::text,current_date,2000,'healthkit');
  prior_code := code;
  -- Exercise the exact database trigger fired by Auth admin hard deletion.
  delete from auth.users where id = a;
  if exists (select 1 from public.users where id = a::text)
    or exists (select 1 from public.steps where user_id = a::text)
    or exists (select 1 from public.group_members where user_id = a::text)
    or exists (select 1 from public.groups where id = solo) then raise exception 'Account cleanup incomplete'; end if;
  result := public.lockstep_group_details(b::text,gid);
  if result->>'owner_id' is distinct from b::text or result->>'invite_code' = prior_code or result->>'role' <> 'owner'
    then raise exception 'Ownership transfer or rotation failed'; end if;
  if not exists (select 1 from public.steps where user_id = b::text and steps = 2000) then raise exception 'Survivor data lost'; end if;
  begin
    insert into public.users(id,name,unlock_policy) values (a::text,'stale token','{}');
    raise exception 'Deleted Auth user could be reprovisioned';
  exception when foreign_key_violation then null;
  end;
  raise notice 'PASS: member invite, owner rename, transactional account deletion, group transfer, ownership isolation and orphan prevention';
end;
$$;
rollback;
