-- Group detail invitations for all current members; owner-only name changes.
-- Additive and safe to re-run after the phases 3/4 migration.
begin;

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

commit;
