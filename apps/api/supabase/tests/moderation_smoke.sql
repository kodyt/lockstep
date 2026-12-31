-- Rollback-only integration test. Run in a development Supabase SQL Editor
-- AFTER the moderation migration, alongside the existing group/deletion tests.
-- Synthetic records only; never deletes or changes real accounts.
begin;

do $$
declare
  signature text;
  rel text;
begin
  foreach signature in array array[
    'public.lockstep_member_visible(text,text)', 'public.lockstep_block_member(text,text,text)',
    'public.lockstep_list_blocks(text)', 'public.lockstep_unblock_member(text,text)',
    'public.lockstep_report_content(text,text,text,text,text)',
    'public.lockstep_group_leaderboard(text,text,date,date)', 'public.lockstep_join_group(text,text,text)'
  ] loop
    if has_function_privilege('anon', signature, 'EXECUTE')
      or has_function_privilege('authenticated', signature, 'EXECUTE')
      or not has_function_privilege('service_role', signature, 'EXECUTE') then
      raise exception 'Incorrect RPC grants: %', signature;
    end if;
  end loop;
  foreach rel in array array['public.user_blocks', 'public.moderation_reports'] loop
    if has_table_privilege('anon', rel, 'SELECT,INSERT,UPDATE,DELETE')
      or has_table_privilege('authenticated', rel, 'SELECT,INSERT,UPDATE,DELETE')
      or not exists (select 1 from pg_class where oid = rel::regclass and relrowsecurity) then
      raise exception 'Incorrect moderation table protection: %', rel;
    end if;
  end loop;
  if has_table_privilege('service_role','public.moderation_reports','UPDATE,DELETE') then
    raise exception 'API may not resolve or delete moderation reports';
  end if;
end;
$$;

set local role service_role;
do $$
declare
  a text := 'qa_' || gen_random_uuid()::text;
  b text := 'qa_' || gen_random_uuid()::text;
  c text := 'qa_' || gen_random_uuid()::text;
  gid text;
  code text;
  other_code text;
  other_group text;
  result jsonb;
  i integer;
begin
  insert into public.users(id,name,unlock_policy) values (a,'QA A','{}'),(b,'QA B','{}'),(c,'QA C','{}');
  result := public.lockstep_create_group(a,'QA moderation');
  gid := result->>'id'; code := result->>'invite_code';
  begin
    perform public.lockstep_block_member(a,gid,b);
    raise exception 'Blocked a nonmember';
  exception when sqlstate 'PT403' then null; end;
  begin
    perform public.lockstep_report_content(c,gid,null,'spam','');
    raise exception 'Outsider reported a private group';
  exception when sqlstate 'PT403' then null; end;
  perform public.lockstep_join_group(b,code,null);
  perform public.lockstep_join_group(c,code,null);
  insert into public.steps(id,user_id,date,steps,source) values
    (gen_random_uuid()::text,a,current_date,1000,'healthkit'),
    (gen_random_uuid()::text,b,current_date,5000,'healthkit'),
    (gen_random_uuid()::text,c,current_date,2000,'healthkit');
  begin
    perform public.lockstep_report_content(a,gid,a,'spam','');
    raise exception 'Self-report permitted';
  exception when sqlstate 'PT400' then null; end;
  begin
    perform public.lockstep_report_content(a,gid,b,'invalid','');
    raise exception 'Invalid reason accepted';
  exception when sqlstate 'PT400' then null; end;
  result := public.lockstep_report_content(a,gid,b,'harassment','QA synthetic detail');
  if not (result->>'reported')::boolean or (result->>'duplicate')::boolean then raise exception 'Report failed'; end if;
  perform public.lockstep_report_content(a,gid,null,'spam','');
  result := public.lockstep_report_content(a,gid,b,'harassment','retry');
  if not (result->>'duplicate')::boolean or (select count(*) from public.moderation_reports where reporter_id = a) <> 2
     or not exists (select 1 from public.moderation_reports where reporter_id = a and target_user_id = b
         and reported_name = 'QA B' and status = 'pending' and details = 'QA synthetic detail') then
    raise exception 'Report snapshot or duplicate handling failed';
  end if;

  perform public.lockstep_block_member(a,gid,b);
  perform public.lockstep_block_member(a,gid,b);
  if public.lockstep_member_visible(a,b) or public.lockstep_member_visible(b,a)
     or not public.lockstep_member_visible(c,b) then raise exception 'Incorrect mutual visibility'; end if;
  result := public.lockstep_group_leaderboard(a,gid,current_date,current_date);
  if jsonb_array_length(result) <> 2 or exists (select 1 from jsonb_array_elements(result) e where e->>'user_id' = b) then
    raise exception 'Blocked member visible to blocker';
  end if;
  result := public.lockstep_group_leaderboard(b,gid,current_date,current_date);
  if jsonb_array_length(result) <> 2 or exists (select 1 from jsonb_array_elements(result) e where e->>'user_id' = a) then
    raise exception 'Blocker visible to blocked member';
  end if;
  result := public.lockstep_group_details(b,gid);
  if result->>'owner_id' is not null or (result->>'member_count')::int <> 2 then raise exception 'Blocked owner or count leak'; end if;
  result := public.lockstep_group_leaderboard(c,gid,current_date,current_date);
  if jsonb_array_length(result) <> 3 then raise exception 'Unrelated member affected'; end if;
  result := public.lockstep_list_blocks(a);
  if jsonb_array_length(result) <> 1 or result->0->>'user_id' is distinct from b
     or public.lockstep_list_blocks(b) <> '[]'::jsonb then raise exception 'Block list incorrect'; end if;
  if (select count(*) from public.group_members where group_id = gid) <> 3 then raise exception 'Block removed a membership'; end if;

  result := public.lockstep_create_group(b,'QA new group');
  other_code := result->>'invite_code'; other_group := result->>'id';
  begin
    perform public.lockstep_join_group(a,other_code,null);
    raise exception 'Blocked relationship joined new group';
  exception when sqlstate 'PT403' then null; end;
  perform public.lockstep_unblock_member(b,a);
  if public.lockstep_member_visible(a,b) then raise exception 'Other actor removed a block'; end if;
  perform public.lockstep_block_member(b,gid,a);
  perform public.lockstep_unblock_member(a,b);
  if public.lockstep_member_visible(a,b) then raise exception 'Mutual block removed by only one actor'; end if;
  perform public.lockstep_unblock_member(b,a);
  if not public.lockstep_member_visible(a,b) then raise exception 'Unblock did not restore visibility'; end if;
  perform public.lockstep_join_group(a,other_code,null);
  -- 10 reports per rolling day, excluding a duplicate pending submission.
  for i in 1..8 loop
    result := public.lockstep_create_group(a,'QA rate limit ' || i);
    perform public.lockstep_report_content(a,result->>'id',null,'other','');
  end loop;
  begin
    perform public.lockstep_report_content(a,other_group,null,'other','');
    raise exception 'Report rate limit not enforced';
  exception when sqlstate 'PT429' then null; end;
  raise notice 'PASS: private reports, deduplication, membership scope, mutual blocks, group joins, ownership metadata and rate limits';
end;
$$;
reset role;

-- Exercise real Auth deletion trigger using synthetic accounts, including
-- cascading reports/blocks and surviving group ownership/step history.
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  result jsonb;
  gid text;
  code text;
begin
  insert into auth.users(id,email,aud,role,created_at,updated_at) values
    (a,'qa-' || a::text || '@example.invalid','authenticated','authenticated',now(),now()),
    (b,'qa-' || b::text || '@example.invalid','authenticated','authenticated',now(),now());
  insert into public.users(id,name,unlock_policy) values (a::text,'QA deletion A','{}'),(b::text,'QA deletion B','{}');
  result := public.lockstep_create_group(a::text,'QA moderation deletion');
  gid := result->>'id'; code := result->>'invite_code';
  perform public.lockstep_join_group(b::text,code,null);
  perform public.lockstep_report_content(b::text,gid,a::text,'other','');
  perform public.lockstep_report_content(a::text,gid,null,'other','');
  perform public.lockstep_block_member(a::text,gid,b::text);
  perform public.lockstep_block_member(b::text,gid,a::text);
  insert into public.steps(id,user_id,date,steps,source) values (gen_random_uuid()::text,b::text,current_date,1000,'healthkit');
  delete from auth.users where id = a;
  if exists (select 1 from public.user_blocks where blocker_id = a::text or blocked_id = a::text)
    or exists (select 1 from public.moderation_reports where reporter_id = a::text or target_user_id = a::text)
    or exists (select 1 from public.users where id = a::text) then raise exception 'Moderation cleanup failed'; end if;
  result := public.lockstep_group_details(b::text,gid);
  if result->>'owner_id' is distinct from b::text or result->>'invite_code' = code then raise exception 'Owner transfer failed'; end if;
  if not exists (select 1 from public.steps where user_id = b::text) then raise exception 'Survivor steps lost'; end if;
  raise notice 'PASS: account deletion cascades moderation rows, preserves survivor data and transfers ownership';
end;
$$;
rollback;
