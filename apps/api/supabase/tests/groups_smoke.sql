-- Optional live database smoke test. Run AFTER the Phase 3/4 migration in
-- the Supabase SQL Editor. Uses synthetic profiles in one transaction;
-- ROLLBACK removes every test profile, membership, group and step total.
begin;

-- Confirm RPCs cannot be called directly with the public/client keys.
do $$
declare
  signature text;
begin
  foreach signature in array array[
    'public.lockstep_create_group(text,text)',
    'public.lockstep_join_group(text,text,text)',
    'public.lockstep_leave_group(text,text)',
    'public.lockstep_rotate_invite(text,text)',
    'public.lockstep_list_groups(text)',
    'public.lockstep_group_leaderboard(text,text,date,date)'
  ] loop
    if has_function_privilege('anon', signature, 'EXECUTE')
      or has_function_privilege('authenticated', signature, 'EXECUTE')
      or not has_function_privilege('service_role', signature, 'EXECUTE') then
      raise exception 'Incorrect execution grants: %', signature;
    end if;
  end loop;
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
  rotated text;
  result jsonb;
  row_b jsonb;
  row_a jsonb;
  row_c jsonb;
  today date := current_date;
begin
  insert into public.users(id, name, unlock_policy) values
    (a, 'QA Owner', '{}'::jsonb), (b, 'QA Member', '{}'::jsonb), (c, 'QA No Data', '{}'::jsonb);

  result := public.lockstep_create_group(a, 'QA transaction smoke test');
  gid := result->>'id';
  code := result->>'invite_code';
  if gid is null or code is null or result->>'role' <> 'owner' or (result->>'member_count')::int <> 1 then
    raise exception 'Group creation failed';
  end if;
  if public.lockstep_group_leaderboard(b, gid, today, today) is not null then
    raise exception 'Nonmember could view leaderboard';
  end if;
  if public.lockstep_list_groups(b) <> '[]'::jsonb then raise exception 'Nonmember group leak'; end if;
  result := public.lockstep_join_group(b, code, null);
  if not (result->>'joined')::boolean then raise exception 'Valid join failed'; end if;
  result := public.lockstep_join_group(b, code, null);
  if (result->>'joined')::boolean then raise exception 'Join was not idempotent'; end if;
  perform public.lockstep_join_group(c, code, null);
  result := public.lockstep_list_groups(b);
  if jsonb_array_length(result) <> 1 or (result->0->>'member_count')::int <> 3 or (result->0 ? 'invite_code') then
    raise exception 'Membership count or invitation privacy failed';
  end if;

  insert into public.steps(id, user_id, date, steps, source, updated_at) values
    (gen_random_uuid()::text, a, today, 4000, 'healthkit', now()),
    (gen_random_uuid()::text, a, today - 1, 2000, 'healthkit', now()),
    (gen_random_uuid()::text, a, today - 7, 123456, 'healthkit', now()),
    (gen_random_uuid()::text, b, today, 0, 'healthkit', now()),
    (gen_random_uuid()::text, c, today, 99999, 'manual', now());
  result := public.lockstep_group_leaderboard(a, gid, today, today);
  select value into row_a from jsonb_array_elements(result) where value->>'user_id' = a;
  select value into row_b from jsonb_array_elements(result) where value->>'user_id' = b;
  select value into row_c from jsonb_array_elements(result) where value->>'user_id' = c;
  if (row_a->>'steps')::int is distinct from 4000 or (row_b->>'steps')::int is distinct from 0
      or row_c is null or row_c->>'steps' is not null or (row_c->>'days_synced')::int is distinct from 0 then
    raise exception 'Daily total, measured zero or missing data handling failed';
  end if;
  result := public.lockstep_group_leaderboard(a, gid, today - 6, today);
  select value into row_a from jsonb_array_elements(result) where value->>'user_id' = a;
  if (row_a->>'steps')::int is distinct from 6000 or (row_a->>'days_synced')::int is distinct from 2 then
    raise exception 'Weekly aggregation/date range failed';
  end if;

  begin
    perform public.lockstep_rotate_invite(b, gid);
    raise exception 'Nonowner rotated invite';
  exception when sqlstate 'PT403' then null;
  end;
  rotated := public.lockstep_rotate_invite(a, gid)->>'invite_code';
  if rotated is null or rotated = code then raise exception 'Invitation rotation failed'; end if;
  begin
    perform public.lockstep_join_group(b, code, null);
    raise exception 'Old invitation accepted';
  exception when sqlstate 'PT404' then null;
  end;
  perform public.lockstep_leave_group(c, gid);
  if public.lockstep_group_leaderboard(c, gid, today, today) is not null then
    raise exception 'Former member can still view leaderboard';
  end if;
  result := public.lockstep_leave_group(a, gid);
  if not (result->>'ownership_transferred')::boolean then raise exception 'Ownership transfer failed'; end if;
  result := public.lockstep_list_groups(b)->0;
  if result->>'owner_id' <> b or result->>'role' <> 'owner' or result->>'invite_code' = rotated then
    raise exception 'New owner or invitation incorrect';
  end if;
  result := public.lockstep_leave_group(b, gid);
  if not (result->>'group_deleted')::boolean or exists (select 1 from public.groups where id = gid) then
    raise exception 'Empty group cleanup failed';
  end if;
  if (select count(*) from public.steps where user_id in (a,b,c)) <> 5 then
    raise exception 'Leaving a group removed personal steps';
  end if;
  raise notice 'PASS: group creation, private access, join idempotency, invitation security, real-zero vs missing, daily/weekly totals, leave and ownership transfer';
end;
$$;

rollback;
