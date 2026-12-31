-- Install before enabling DELETE /v1/me. Nothing is deleted by applying this migration.
-- The Auth admin deletion and all application cleanup execute in the same DB transaction.
begin;

-- Existing legacy test/seed IDs may be non-UUIDs. Real Supabase accounts have UUIDs.
-- NOT VALID preserves pre-existing orphan rows without permitting any NEW UUID
-- profile without a corresponding auth.users row.
alter table public.users add column if not exists auth_user_id uuid generated always as (
  case when id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  then id::uuid else null end
) stored;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.users'::regclass and conname = 'lockstep_users_auth_fk') then
    alter table public.users add constraint lockstep_users_auth_fk
      foreign key (auth_user_id) references auth.users(id) on delete cascade not valid;
  end if;
end;
$$;
create index if not exists lockstep_users_auth_user_idx on public.users(auth_user_id);

-- Supabase Auth hard-deletes the auth user using its own DB role. The narrowly
-- scoped trigger needs access to application tables; never expose it as an RPC.
create or replace function public.lockstep_cleanup_deleted_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group_id text;
begin
  -- Serialize this account's create/join operations before transferring groups.
  perform 1 from public.users where id = old.id::text for update;
  for v_group_id in
    select group_id from public.group_members where user_id = old.id::text order by group_id
  loop
    -- A concurrent owner departure may have removed the membership.
    if exists (select 1 from public.group_members where group_id = v_group_id and user_id = old.id::text) then
      perform public.lockstep_leave_group(old.id::text, v_group_id);
    end if;
  end loop;
  -- All owned application rows and step history cascade from this profile.
  delete from public.users where id = old.id::text;
  return old;
end;
$$;
revoke all on function public.lockstep_cleanup_deleted_account() from public, anon, authenticated;
drop trigger if exists lockstep_cleanup_deleted_account on auth.users;
create trigger lockstep_cleanup_deleted_account before delete on auth.users
  for each row execute function public.lockstep_cleanup_deleted_account();

-- Fail closed if the deletion trigger has not been installed or was disabled.
create or replace function public.lockstep_account_deletion_ready()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from pg_catalog.pg_trigger where tgrelid = 'auth.users'::regclass
      and tgname = 'lockstep_cleanup_deleted_account' and tgenabled in ('O','A')
  ) and exists (
    select 1 from pg_catalog.pg_constraint where conrelid = 'public.users'::regclass
      and conname = 'lockstep_users_auth_fk'
  );
$$;
revoke all on function public.lockstep_account_deletion_ready() from public, anon, authenticated;
grant execute on function public.lockstep_account_deletion_ready() to service_role;
commit;
