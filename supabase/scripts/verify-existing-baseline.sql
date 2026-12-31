-- Read-only checklist before marking the historical baseline as applied.
-- Run in the existing Lockstep production SQL Editor. Every result must be true.
-- Also run the rollback-only group/account deletion smoke tests and review any
-- manual schema changes that aren't represented in the versioned baseline.
with expected_tables(name) as (
  values ('users'), ('steps'), ('app_groups'), ('apps'), ('groups'),
    ('group_members'), ('unlock_events')
), expected_columns(table_name, column_name) as (
  values ('steps', 'updated_at'), ('groups', 'invite_code'), ('users', 'auth_user_id')
), expected_rpcs(signature) as (
  values
    ('public.lockstep_create_group(text,text)'),
    ('public.lockstep_join_group(text,text,text)'),
    ('public.lockstep_leave_group(text,text)'),
    ('public.lockstep_rotate_invite(text,text)'),
    ('public.lockstep_list_groups(text)'),
    ('public.lockstep_group_leaderboard(text,text,date,date)'),
    ('public.lockstep_group_details(text,text)'),
    ('public.lockstep_rename_group(text,text,text)'),
    ('public.lockstep_account_deletion_ready()')
), checks as (
  select 'table exists and RLS enabled: public.' || t.name as check_name,
    coalesce(c.relrowsecurity, false) as ok
  from expected_tables t
  left join pg_catalog.pg_class c on c.oid = to_regclass('public.' || t.name)
  union all
  select 'column exists: public.' || e.table_name || '.' || e.column_name,
    exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = e.table_name and c.column_name = e.column_name
    )
  from expected_columns e
  union all
  select 'server-only RPC: ' || r.signature,
    coalesce(
      has_function_privilege('service_role', to_regprocedure(r.signature), 'EXECUTE')
      and not has_function_privilege('anon', to_regprocedure(r.signature), 'EXECUTE')
      and not has_function_privilege('authenticated', to_regprocedure(r.signature), 'EXECUTE'),
      false
    )
  from expected_rpcs r
  union all
  select 'account deletion trigger enabled', exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = 'auth.users'::regclass
      and tgname = 'lockstep_cleanup_deleted_account'
      and tgenabled in ('O', 'A')
  )
  union all
  select 'account deletion foreign key exists', exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = to_regclass('public.users')
      and conname = 'lockstep_users_auth_fk'
      and confrelid = 'auth.users'::regclass
      and confdeltype = 'c'
  )
)
select check_name, ok from checks order by check_name;
