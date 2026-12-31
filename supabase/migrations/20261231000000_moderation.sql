-- Additive 1.0 moderation schema. No health data, invitation secrets, or email
-- addresses are collected as structured report fields. Only the service role
-- can call the RPCs; the SQL/Table Editor is the administrator review surface.
begin;

create table public.user_blocks (
  blocker_id text not null references public.users(id) on delete cascade,
  blocked_id text not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks(blocked_id, blocker_id);

create table public.moderation_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id text not null references public.users(id) on delete cascade,
  group_id text not null references public.groups(id) on delete cascade,
  target_user_id text references public.users(id) on delete cascade,
  reported_name text not null check (char_length(reported_name) <= 50),
  reason text not null check (reason in ('inappropriate_name','harassment','impersonation','spam','other')),
  details text not null default '' check (char_length(details) <= 300),
  status text not null default 'pending' check (status in ('pending','reviewed','actioned','dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  resolution text check (char_length(resolution) <= 400),
  check (target_user_id is null or target_user_id <> reporter_id),
  check ((status = 'pending' and reviewed_at is null) or (status <> 'pending' and reviewed_at is not null))
);
create index moderation_reports_queue_idx on public.moderation_reports(status, created_at);
create index moderation_reports_reporter_idx on public.moderation_reports(reporter_id, created_at);
create index moderation_reports_group_idx on public.moderation_reports(group_id);
create index moderation_reports_target_idx on public.moderation_reports(target_user_id);
create unique index moderation_pending_dedupe_idx on public.moderation_reports
  (reporter_id, group_id, (coalesce(target_user_id, ''))) where status = 'pending';

alter table public.user_blocks enable row level security;
alter table public.moderation_reports enable row level security;
revoke all on table public.user_blocks, public.moderation_reports from public, anon, authenticated, service_role;
grant select, insert, delete on table public.user_blocks to service_role;
-- The API can submit reports, not change status, delete reports, or expose
-- the queue. Dashboard administrators use their existing privileged access.
grant select, insert on table public.moderation_reports to service_role;

create or replace function public.lockstep_member_visible(p_user_id text, p_other_id text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select not exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = p_user_id and b.blocked_id = p_other_id)
       or (b.blocker_id = p_other_id and b.blocked_id = p_user_id)
  );
$$;

create or replace function public.lockstep_block_member(p_user_id text, p_group_id text, p_target_user_id text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if p_target_user_id is null or p_user_id = p_target_user_id then
    raise exception using errcode = 'PT400', message = 'Invalid block target';
  end if;
  perform 1 from public.users where id = p_user_id for no key update;
  if not found then raise exception using errcode = 'PT403', message = 'Profile unavailable'; end if;
  -- Idempotent retry remains safe even if membership changed since blocking.
  if exists (select 1 from public.user_blocks where blocker_id = p_user_id and blocked_id = p_target_user_id) then
    return jsonb_build_object('blocked', true);
  end if;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_user_id)
     or not exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_target_user_id) then
    raise exception using errcode = 'PT403', message = 'Member unavailable';
  end if;
  if (select count(*) from public.user_blocks where blocker_id = p_user_id) >= 200 then
    raise exception using errcode = 'PT429', message = 'Block list limit reached';
  end if;
  insert into public.user_blocks(blocker_id, blocked_id) values (p_user_id, p_target_user_id);
  return jsonb_build_object('blocked', true);
end;
$$;

create or replace function public.lockstep_list_blocks(p_user_id text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', b.blocked_id, 'name', u.name,
      'created_at', b.created_at) order by b.created_at desc, b.blocked_id), '[]'::jsonb)
  from public.user_blocks b join public.users u on u.id = b.blocked_id where b.blocker_id = p_user_id;
$$;

create or replace function public.lockstep_unblock_member(p_user_id text, p_target_user_id text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.user_blocks where blocker_id = p_user_id and blocked_id = p_target_user_id;
  return jsonb_build_object('blocked', false);
end;
$$;

create or replace function public.lockstep_report_content(p_user_id text, p_group_id text, p_target_user_id text, p_reason text, p_details text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_existing uuid;
  v_name text;
begin
  if p_reason is null or p_reason not in ('inappropriate_name','harassment','impersonation','spam','other')
     or p_details is null or char_length(p_details) > 300 or p_user_id = p_target_user_id then
    raise exception using errcode = 'PT400', message = 'Invalid report';
  end if;
  -- Serialize reports by reporter so duplicate submissions and rate limits
  -- remain reliable across multiple clients and Edge workers.
  perform 1 from public.users where id = p_user_id for no key update;
  if not found then raise exception using errcode = 'PT403', message = 'Profile unavailable'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_user_id) then
    raise exception using errcode = 'PT403', message = 'Group unavailable';
  end if;
  if p_target_user_id is not null then
    select u.name into v_name from public.users u
      join public.group_members gm on gm.user_id = u.id and gm.group_id = p_group_id
      where u.id = p_target_user_id;
  else
    select name into v_name from public.groups where id = p_group_id;
  end if;
  if not found then raise exception using errcode = 'PT403', message = 'Report target unavailable'; end if;
  select id into v_existing from public.moderation_reports
    where reporter_id = p_user_id and group_id = p_group_id
      and target_user_id is not distinct from p_target_user_id and status = 'pending';
  if found then return jsonb_build_object('reported', true, 'duplicate', true); end if;
  if (select count(*) from public.moderation_reports where reporter_id = p_user_id
      and created_at >= now() - interval '24 hours') >= 10 then
    raise exception using errcode = 'PT429', message = 'Report limit reached';
  end if;
  insert into public.moderation_reports(reporter_id, group_id, target_user_id, reported_name, reason, details)
    values (p_user_id, p_group_id, p_target_user_id, left(v_name, 50), p_reason, p_details);
  return jsonb_build_object('reported', true, 'duplicate', false);
end;
$$;

-- The existing group RPC contract is maintained for already-installed clients.
-- Membership stays private; only visible members are ranked/counted, and a
-- blocked owner ID is redacted. Joining a NEW shared group checks visibility.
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
  -- Existing shared memberships may remain after a block. Prevent NEW joins
  -- into a group with a blocked relationship; do not disclose who blocked whom.
  if exists (select 1 from public.group_members m where m.group_id = v_group.id
      and not public.lockstep_member_visible(p_user_id, m.user_id)) then
    raise exception using errcode = 'PT403', message = 'This group is unavailable to join';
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
      where gm.group_id = p_group_id and public.lockstep_member_visible(p_user_id, gm.user_id)
      group by gm.user_id, u.name, g.owner_id
    ) t
  ), '[]'::jsonb) else null end;
$$;

create or replace function public.lockstep_list_groups(p_user_id text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg((to_jsonb(g) - 'invite_code' - 'owner_id') || jsonb_build_object(
    'owner_id', case when public.lockstep_member_visible(p_user_id, g.owner_id) then g.owner_id else null end,
    'role', case when g.owner_id = p_user_id then 'owner' else 'member' end,
    'opt_out_of_unlock', gm.opt_out_of_unlock,
    'member_count', (select count(*) from public.group_members m where m.group_id = g.id and public.lockstep_member_visible(p_user_id, m.user_id))
  ) || case when g.owner_id = p_user_id then jsonb_build_object('invite_code', g.invite_code) else '{}'::jsonb end
    order by g.created_at, g.id), '[]'::jsonb)
  from public.group_members gm join public.groups g on g.id = gm.group_id
  where gm.user_id = p_user_id;
$$;

create or replace function public.lockstep_group_details(p_user_id text, p_group_id text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select (to_jsonb(g) - 'owner_id') || jsonb_build_object(
    'owner_id', case when public.lockstep_member_visible(p_user_id, g.owner_id) then g.owner_id else null end,
    'role', case when g.owner_id = p_user_id then 'owner' else 'member' end,
    'member_count', (select count(*) from public.group_members m where m.group_id = g.id and public.lockstep_member_visible(p_user_id, m.user_id)),
    'opt_out_of_unlock', gm.opt_out_of_unlock
  )
  from public.groups g join public.group_members gm on gm.group_id = g.id
  where g.id = p_group_id and gm.user_id = p_user_id;
$$;

revoke all on function public.lockstep_member_visible(text,text),
  public.lockstep_block_member(text,text,text), public.lockstep_list_blocks(text),
  public.lockstep_unblock_member(text,text), public.lockstep_report_content(text,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.lockstep_member_visible(text,text),
  public.lockstep_block_member(text,text,text), public.lockstep_list_blocks(text),
  public.lockstep_unblock_member(text,text), public.lockstep_report_content(text,text,text,text,text)
  to service_role;
-- CREATE OR REPLACE retains existing service-only grants on the group RPCs.
commit;
