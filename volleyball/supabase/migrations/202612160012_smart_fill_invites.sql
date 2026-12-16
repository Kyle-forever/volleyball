begin;

-- 智能补人：个人可接邀请开关与每周可用时段。
alter table public.profiles
  add column if not exists accepts_game_invites boolean not null default false;
alter table public.profiles
  add column if not exists availability_slots jsonb not null default '[]'::jsonb;
alter table public.profiles drop constraint if exists profiles_availability_slots_check;
alter table public.profiles
  add constraint profiles_availability_slots_check check (jsonb_typeof(availability_slots) = 'array');

-- 球局邀请：房主 → 球友，24 小时过期；接受后自动报名。
create table if not exists public.game_invites (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  host_id uuid not null references public.profiles(id) on delete cascade,
  invitee_id uuid not null references public.profiles(id) on delete cascade,
  position text,
  tier text not null default 'consider',
  basis text[] not null default '{}',
  status text not null default 'pending',
  decline_reason text,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint game_invites_not_self check (host_id <> invitee_id),
  constraint game_invites_position_check check (position is null or position in ('receiver', 'outside', 'middle', 'setter', 'libero', 'opposite', 'flexible')),
  constraint game_invites_tier_check check (tier in ('high', 'good', 'consider')),
  constraint game_invites_status_check check (status in ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  constraint game_invites_decline_reason_check check (decline_reason is null or decline_reason in ('busy', 'location', 'level', 'not_interested', 'other'))
);

create unique index if not exists game_invites_pending_pair_idx
  on public.game_invites (game_id, invitee_id)
  where status = 'pending';
create index if not exists game_invites_game_idx on public.game_invites (game_id, created_at desc);
create index if not exists game_invites_host_idx on public.game_invites (host_id, created_at desc);
create index if not exists game_invites_invitee_idx on public.game_invites (invitee_id, created_at desc);

alter table public.game_invites enable row level security;
grant select on public.game_invites to authenticated;
revoke insert, update, delete on public.game_invites from public, anon, authenticated;

drop policy if exists "participants read game invites" on public.game_invites;
create policy "participants read game invites" on public.game_invites
  for select to authenticated
  using (host_id = auth.uid() or invitee_id = auth.uid());

-- 私信扩展：邀请卡片消息（kind='game_invite'）以及关联邀请。
alter table public.direct_messages add column if not exists kind text not null default 'text';
alter table public.direct_messages add column if not exists invite_id uuid;
alter table public.direct_messages drop constraint if exists direct_messages_kind_check;
alter table public.direct_messages
  add constraint direct_messages_kind_check check (kind in ('text', 'game_invite'));
alter table public.direct_messages drop constraint if exists direct_messages_invite_id_fkey;
alter table public.direct_messages
  add constraint direct_messages_invite_id_fkey
  foreign key (invite_id) references public.game_invites(id) on delete set null;

drop policy if exists "friends send direct messages" on public.direct_messages;
drop policy if exists "friends or invited players send direct messages" on public.direct_messages;
create policy "friends or invited players send direct messages" on public.direct_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and kind = 'text'
    and (
      exists (
        select 1 from public.friendships f
        where f.status = 'accepted'
          and (
            (f.requester_id = auth.uid() and f.addressee_id = recipient_id)
            or (f.addressee_id = auth.uid() and f.requester_id = recipient_id)
          )
      )
      or exists (
        select 1 from public.game_invites gi
        where gi.status = 'accepted'
          and (
            (gi.host_id = auth.uid() and gi.invitee_id = recipient_id)
            or (gi.invitee_id = auth.uid() and gi.host_id = recipient_id)
          )
      )
    )
  );

drop policy if exists "recipients mark direct messages read" on public.direct_messages;
create policy "recipients mark direct messages read" on public.direct_messages
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- 创建邀请：仅球局房主可为未满、未开局的排球球局邀请已开启接邀请的球友。
create or replace function public.create_game_invite(
  p_game_id uuid,
  p_invitee_id uuid,
  p_position text,
  p_tier text,
  p_basis text[],
  p_message text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  host uuid := auth.uid();
  target public.profiles%rowtype;
  game public.games%rowtype;
  invite_id uuid;
  pending_count integer;
  recent_count integer;
  position text := p_position;
  tier text := coalesce(p_tier, 'consider');
  basis text[] := coalesce(p_basis, array[]::text[]);
  message_body text := coalesce(nullif(btrim(p_message), ''), '邀请你加入球局');
begin
  if host is null then
    raise exception '请先登录再发送邀请' using errcode = '42501';
  end if;
  if p_invitee_id is null or host = p_invitee_id then
    raise exception '不能邀请自己';
  end if;
  select * into game from public.games where id = p_game_id for update;
  if not found then
    raise exception '球局不存在';
  end if;
  if game.host_id is distinct from host then
    raise exception '只有发局者可以邀请球友';
  end if;
  if coalesce(game.sport, 'volleyball') <> 'volleyball' then
    raise exception '智能补人首版仅支持排球球局';
  end if;
  if game.status <> 'open' then
    raise exception '当前球局已关闭或已满员，暂时不能邀请';
  end if;
  if game.starts_at <= now() then
    raise exception '球局已开始或结束';
  end if;
  if (select count(*) from public.registrations where game_id = p_game_id) >= game.max_players then
    raise exception '球局已满员';
  end if;
  select * into target from public.profiles where id = p_invitee_id;
  if not found then
    raise exception '找不到该球友';
  end if;
  if not coalesce(target.accepts_game_invites, false) then
    raise exception '对方尚未开启接收球局邀请';
  end if;
  if exists (select 1 from public.registrations where game_id = p_game_id and player_id = p_invitee_id) then
    raise exception '对方已报名该球局';
  end if;

  update public.game_invites
  set status = 'expired', responded_at = coalesce(responded_at, now())
  where game_id = p_game_id and invitee_id = p_invitee_id and status = 'pending' and expires_at <= now();

  if exists (select 1 from public.game_invites where game_id = p_game_id and invitee_id = p_invitee_id and status = 'pending') then
    raise exception '已向对方发送过邀请，请等待回复';
  end if;
  if exists (
    select 1 from public.game_invites
    where host_id = host and invitee_id = p_invitee_id and status = 'declined'
      and responded_at > now() - interval '24 hours'
  ) then
    raise exception '对方刚拒绝过邀请，请 24 小时后再试';
  end if;

  select count(*) into pending_count
  from public.game_invites
  where host_id = host and status = 'pending' and expires_at > now();
  if pending_count >= 10 then
    raise exception '待回复的球局邀请较多（最多 10 条），请稍后再试';
  end if;
  select count(*) into recent_count
  from public.game_invites
  where host_id = host and created_at > now() - interval '24 hours';
  if recent_count >= 30 then
    raise exception '今日邀请次数已达上限';
  end if;

  if position is not null and position not in ('receiver', 'outside', 'middle', 'setter', 'libero', 'opposite', 'flexible') then
    position := null;
  end if;
  if tier not in ('high', 'good', 'consider') then
    tier := 'consider';
  end if;

  insert into public.game_invites (game_id, host_id, invitee_id, position, tier, basis, status, expires_at)
  values (p_game_id, host, p_invitee_id, position, tier, basis, 'pending', now() + interval '24 hours')
  returning id into invite_id;

  insert into public.direct_messages (sender_id, recipient_id, body, kind, invite_id)
  values (host, p_invitee_id, left(message_body, 500), 'game_invite', invite_id);

  return invite_id;
end;
$$;

alter function public.create_game_invite(uuid, uuid, text, text, text[], text) owner to postgres;
revoke execute on function public.create_game_invite(uuid, uuid, text, text, text[], text) from public, anon;
grant execute on function public.create_game_invite(uuid, uuid, text, text, text[], text) to authenticated;

-- 回复邀请：接受时原子自动报名；拒绝原因可空。
create or replace function public.respond_game_invite(
  p_invite_id uuid,
  p_accept boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite public.game_invites%rowtype;
  profile public.profiles%rowtype;
  choices text[] := array[]::text[];
  fallback text;
  candidate text;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  select * into invite from public.game_invites where id = p_invite_id for update;
  if not found then
    raise exception '邀请不存在';
  end if;
  if invite.invitee_id <> auth.uid() then
    raise exception '无权处理该邀请';
  end if;
  if invite.status <> 'pending' then
    raise exception '邀请已处理';
  end if;
  if invite.expires_at <= now() then
    update public.game_invites set status = 'expired', responded_at = now() where id = p_invite_id;
    raise exception '邀请已过期';
  end if;

  if p_accept then
    select * into profile from public.profiles where id = auth.uid();
    for candidate in
      select distinct position
      from unnest(
        coalesce(profile.preferred_positions, array[]::text[])
        || case when invite.position in ('receiver', 'outside', 'middle', 'setter', 'libero', 'opposite')
                then array[invite.position] else array[]::text[] end
      ) as item(position)
      where position in ('receiver', 'outside', 'middle', 'setter', 'libero', 'opposite')
    loop
      choices := array_append(choices, candidate);
    end loop;
    if cardinality(choices) < 2 then
      foreach fallback in array array['receiver', 'setter', 'outside', 'middle', 'libero', 'opposite'] loop
        if not fallback = any(choices) then
          choices := array_append(choices, fallback);
        end if;
        exit when cardinality(choices) >= 2;
      end loop;
    end if;
    perform public.join_game(invite.game_id, choices[1], choices);
    update public.game_invites
    set status = 'accepted', decline_reason = null, responded_at = now()
    where id = p_invite_id;
  else
    if p_reason is not null and p_reason not in ('busy', 'location', 'level', 'not_interested', 'other') then
      p_reason := 'other';
    end if;
    update public.game_invites
    set status = 'declined', decline_reason = nullif(btrim(p_reason), ''), responded_at = now()
    where id = p_invite_id;
  end if;
end;
$$;

alter function public.respond_game_invite(uuid, boolean, text) owner to postgres;
revoke execute on function public.respond_game_invite(uuid, boolean, text) from public, anon;
grant execute on function public.respond_game_invite(uuid, boolean, text) to authenticated;

-- 房主撤回未回复的邀请（同时更新卡片状态）。
create or replace function public.cancel_game_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite public.game_invites%rowtype;
begin
  select * into invite from public.game_invites where id = p_invite_id for update;
  if not found then
    raise exception '邀请不存在';
  end if;
  if invite.host_id <> auth.uid() then
    raise exception '无权撤回该邀请';
  end if;
  if invite.status <> 'pending' then
    raise exception '邀请已处理';
  end if;
  update public.game_invites set status = 'cancelled', responded_at = now() where id = p_invite_id;
end;
$$;

alter function public.cancel_game_invite(uuid) owner to postgres;
revoke execute on function public.cancel_game_invite(uuid) from public, anon;
grant execute on function public.cancel_game_invite(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
