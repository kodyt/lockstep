-- Lockstep baseline as of 2026-12-30. Snapshot of the pre-CI schema.
-- Existing production: verify the schema and record this version as applied;
-- do not execute this historical baseline against production again.
-- New empty databases: apply normally, followed by later migrations.
begin;

create table if not exists users (
  id text primary key,
  name text not null,
  daily_goal integer not null default 8000,
  unlock_policy jsonb not null,
  grace_unlocks_remaining integer not null default 2,
  manual_overrides_remaining integer not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists steps (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  date date not null,
  steps integer not null default 0,
  source text not null default 'manual',
  updated_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, date)
);

-- Phase 2: existing rows have no known health synchronization timestamp.
alter table public.steps add column if not exists updated_at timestamptz;

create index if not exists steps_user_date_idx on steps (user_id, date);

create table if not exists app_groups (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists apps (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  name text not null,
  group_id text references app_groups(id) on delete set null,
  enabled boolean not null default true,
  unlock_mode text not null default 'incremental',
  unlock_cost_minutes integer not null default 10,
  created_at timestamptz not null default now()
);

create table if not exists groups (
  id text primary key,
  name text not null,
  owner_id text not null references users(id) on delete cascade,
  goal_steps integer not null default 20000,
  mode text not null default 'shared',
  created_at timestamptz not null default now()
);

create table if not exists group_members (
  id text primary key,
  group_id text not null references groups(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  role text not null default 'member',
  opt_out_of_unlock boolean not null default false,
  created_at timestamptz not null default now(),
  unique (group_id, user_id)
);

create table if not exists unlock_events (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  date date not null,
  type text not null,
  created_at timestamptz not null default now()
);

-- Idempotent Phase 1 migration for existing installations.
-- This secret is distinct from the public group ID; only owners receive it.
alter table public.groups
  add column if not exists invite_code text not null default gen_random_uuid()::text;
create unique index if not exists groups_invite_code_idx on public.groups(invite_code);

-- Stop older profiles that used an email address from displaying it in groups.
update public.users set name = 'Member'
where name like '%@%';

-- This architecture allows only the server (service_role) to access app data.
-- Supabase Auth continues to be used directly by the mobile app for login.
-- No authenticated/anon policies are required: requests go through Express.
alter table public.users enable row level security;
alter table public.steps enable row level security;
alter table public.app_groups enable row level security;
alter table public.apps enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.unlock_events enable row level security;

revoke all on table public.users, public.steps, public.app_groups, public.apps,
  public.groups, public.group_members, public.unlock_events from public, anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.users, public.steps,
  public.app_groups, public.apps, public.groups, public.group_members,
  public.unlock_events to service_role;

-- Phase 3/4 (also available as a standalone migration).
create index if not exists group_members_user_id_idx on public.group_members(user_id);

-- All functions run as the server role (SECURITY INVOKER), not as the owner of
-- the function. Their actor argument must be supplied from a verified JWT by
-- Express. Neither anon nor authenticated users may execute them directly.
create or replace function public.lockstep_create_group(p_user_id text, p_name text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 50
      or p_name ~ '[[:cntrl:]]' then
    raise exception using errcode = 'PT400', message = 'Enter a group name of 1–50 characters';
  end if;
  -- Serialize this user's create/join operations, including the membership cap.
  perform 1 from public.users where id = p_user_id for no key update;
  if not found then
    raise exception using errcode = 'PT404', message = 'Profile not found';
  end if;
  if (select count(*) from public.group_members where user_id = p_user_id) >= 20 then
    raise exception using errcode = 'PT409', message = 'You can join up to 20 groups';
  end if;
  insert into public.groups(id, name, owner_id)
    values ('grp_' || pg_catalog.gen_random_uuid()::text, btrim(p_name), p_user_id)
    returning * into v_group;
  insert into public.group_members(id, group_id, user_id, role)
    values ('gm_' || pg_catalog.gen_random_uuid()::text, v_group.id, p_user_id, 'owner');
  return to_jsonb(v_group) || jsonb_build_object('role', 'owner', 'member_count', 1, 'opt_out_of_unlock', false);
end;
$$;

create or replace function public.lockstep_join_group(p_user_id text, p_invite_code text, p_group_id text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
begin
  -- Same lock order as create. Locking the group serializes capacity checks,
  -- joins, invite rotation and owner transfers.
  perform 1 from public.users where id = p_user_id for no key update;
  if not found then
    raise exception using errcode = 'PT404', message = 'Profile not found';
  end if;
  select * into v_group from public.groups
    where invite_code = p_invite_code and (p_group_id is null or id = p_group_id)
    for update;
  if not found then
    raise exception using errcode = 'PT404', message = 'Invalid group invitation';
  end if;
  if exists (select 1 from public.group_members where group_id = v_group.id and user_id = p_user_id) then
    return jsonb_build_object('group_id', v_group.id, 'joined', false);
  end if;
  if (select count(*) from public.group_members where user_id = p_user_id) >= 20 then
    raise exception using errcode = 'PT409', message = 'You can join up to 20 groups';
  end if;
  if (select count(*) from public.group_members where group_id = v_group.id) >= 50 then
    raise exception using errcode = 'PT409', message = 'This group is full (50 members)';
  end if;
  insert into public.group_members(id, group_id, user_id, role)
    values ('gm_' || pg_catalog.gen_random_uuid()::text, v_group.id, p_user_id, 'member');
  return jsonb_build_object('group_id', v_group.id, 'joined', true);
end;
$$;

create or replace function public.lockstep_leave_group(p_user_id text, p_group_id text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
  v_successor text;
begin
  select * into v_group from public.groups where id = p_group_id for update;
  if not found or not exists (
    select 1 from public.group_members where group_id = p_group_id and user_id = p_user_id
  ) then
    raise exception using errcode = 'PT403', message = 'You are not a member of this group';
  end if;
  if v_group.owner_id = p_user_id then
    select user_id into v_successor from public.group_members
      where group_id = p_group_id and user_id <> p_user_id
      order by created_at, id limit 1;
    if not found then
      -- Only group metadata and its memberships are deleted. Step rows belong
      -- to the user, not the group, and are never touched here.
      delete from public.groups where id = p_group_id;
      return jsonb_build_object('left', true, 'group_deleted', true, 'ownership_transferred', false);
    end if;
    update public.groups set owner_id = v_successor, invite_code = pg_catalog.gen_random_uuid()::text
      where id = p_group_id;
    update public.group_members set role = 'owner' where group_id = p_group_id and user_id = v_successor;
  end if;
  delete from public.group_members where group_id = p_group_id and user_id = p_user_id;
  return jsonb_build_object('left', true, 'group_deleted', false, 'ownership_transferred', v_successor is not null);
end;
$$;

create or replace function public.lockstep_rotate_invite(p_user_id text, p_group_id text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text;
begin
  -- Group owner must also be a current member.
  update public.groups g set invite_code = pg_catalog.gen_random_uuid()::text
    where g.id = p_group_id and g.owner_id = p_user_id
      and exists (select 1 from public.group_members gm where gm.group_id = g.id and gm.user_id = p_user_id)
    returning invite_code into v_code;
  if not found then
    raise exception using errcode = 'PT403', message = 'Only the group owner can change the invitation';
  end if;
  return jsonb_build_object('invite_code', v_code);
end;
$$;

-- Read only the actor's own memberships; count members in the same snapshot.
-- Never include invite secrets for members who are not the current owner.
create or replace function public.lockstep_list_groups(p_user_id text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg((to_jsonb(g) - 'invite_code') || jsonb_build_object(
    'role', case when g.owner_id = p_user_id then 'owner' else 'member' end,
    'opt_out_of_unlock', gm.opt_out_of_unlock,
    'member_count', (select count(*) from public.group_members m where m.group_id = g.id)
  ) || case when g.owner_id = p_user_id then jsonb_build_object('invite_code', g.invite_code) else '{}'::jsonb end
    order by g.created_at, g.id), '[]'::jsonb)
  from public.group_members gm join public.groups g on g.id = gm.group_id
  where gm.user_id = p_user_id;
$$;

-- Authorization and aggregation are evaluated in one statement snapshot.
-- NULL means not a member; a member with no measurements has NULL steps.
-- No raw health samples, contact details, or invitation secrets leave this RPC.
create or replace function public.lockstep_group_leaderboard(p_user_id text, p_group_id text, p_start date, p_end date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case when exists (
    select 1 from public.group_members where group_id = p_group_id and user_id = p_user_id
  ) then coalesce((
    select jsonb_agg(to_jsonb(t)) from (
      select gm.user_id, u.name,
        case when g.owner_id = gm.user_id then 'owner' else 'member' end as role,
        sum(s.steps) as steps, count(s.date) as days_synced
      from public.group_members gm
      join public.groups g on g.id = gm.group_id
      join public.users u on u.id = gm.user_id
      left join public.steps s on s.user_id = gm.user_id and s.source = 'healthkit'
        and s.date between p_start and p_end
      where gm.group_id = p_group_id
      group by gm.user_id, u.name, g.owner_id
    ) t
  ), '[]'::jsonb) else null end;
$$;

revoke all on function public.lockstep_create_group(text,text),
  public.lockstep_join_group(text,text,text), public.lockstep_leave_group(text,text),
  public.lockstep_rotate_invite(text,text), public.lockstep_list_groups(text),
  public.lockstep_group_leaderboard(text,text,date,date) from public, anon, authenticated;
grant execute on function public.lockstep_create_group(text,text),
  public.lockstep_join_group(text,text,text), public.lockstep_leave_group(text,text),
  public.lockstep_rotate_invite(text,text), public.lockstep_list_groups(text),
  public.lockstep_group_leaderboard(text,text,date,date) to service_role;


create or replace function public.lockstep_group_details(p_user_id text, p_group_id text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select to_jsonb(g) || jsonb_build_object(
    'role', case when g.owner_id = p_user_id then 'owner' else 'member' end,
    'member_count', (select count(*) from public.group_members m where m.group_id = g.id),
    'opt_out_of_unlock', gm.opt_out_of_unlock
  )
  from public.groups g join public.group_members gm on gm.group_id = g.id
  where g.id = p_group_id and gm.user_id = p_user_id;
$$;

create or replace function public.lockstep_rename_group(p_user_id text, p_group_id text, p_name text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_name text;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 50
      or p_name ~ '[[:cntrl:]]' then
    raise exception using errcode = 'PT400', message = 'Enter a group name of 1–50 characters';
  end if;
  update public.groups g set name = btrim(p_name)
    where g.id = p_group_id and g.owner_id = p_user_id
      and exists (select 1 from public.group_members gm where gm.group_id = g.id and gm.user_id = p_user_id)
    returning g.name into v_name;
  if not found then
    raise exception using errcode = 'PT403', message = 'Only the group owner can rename the group';
  end if;
  return jsonb_build_object('name', v_name);
end;
$$;

revoke all on function public.lockstep_group_details(text,text),
  public.lockstep_rename_group(text,text,text) from public, anon, authenticated;
grant execute on function public.lockstep_group_details(text,text),
  public.lockstep_rename_group(text,text,text) to service_role;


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
