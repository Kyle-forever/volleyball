begin;

create table if not exists public.game_removed_members (
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  primary key (game_id, player_id)
);

alter table public.game_removed_members enable row level security;
revoke all on public.game_removed_members from public, anon, authenticated;

create or replace function public.prevent_removed_game_member_join()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  game_status text;
begin
  -- 与房主操作统一先锁同一条球局记录，防止移除与重新报名同时发生。
  select status into game_status from public.games where id = new.game_id for update;
  if game_status is distinct from 'open' then
    raise exception '球局不存在或已关闭';
  end if;
  if exists (
    select 1 from public.game_removed_members
    where game_id = new.game_id and player_id = new.player_id
  ) then
    raise exception '你已被移出本场球局';
  end if;
  return new;
end;
$$;

alter function public.prevent_removed_game_member_join() owner to postgres;
revoke all on function public.prevent_removed_game_member_join() from public, anon, authenticated;

drop trigger if exists prevent_removed_game_member_join on public.registrations;
create trigger prevent_removed_game_member_join
  before insert on public.registrations
  for each row execute function public.prevent_removed_game_member_join();

create or replace function public.manage_game(
  p_game_id uuid,
  p_action text,
  p_player_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  game public.games%rowtype;
begin
  if caller_id is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into game from public.games
  where id = p_game_id
  for update;

  if not found then
    raise exception '球局不存在';
  end if;
  if game.host_id is distinct from caller_id then
    raise exception '只有当前房主可以管理球局' using errcode = '42501';
  end if;
  if game.status not in ('open', 'full') then
    raise exception '球局已关闭';
  end if;

  case p_action
    when 'disband' then
      update public.games set status = 'cancelled' where id = p_game_id;
    when 'kick' then
      if p_player_id is null or p_player_id = caller_id then
        raise exception '请选择其他已报名球友';
      end if;
      delete from public.registrations where game_id = p_game_id and player_id = p_player_id;
      if not found then
        raise exception '该球友已不在报名名单中';
      end if;
      insert into public.game_removed_members (game_id, player_id)
      values (p_game_id, p_player_id)
      on conflict do nothing;
      if game.status = 'full'
         and (select count(*) from public.registrations where game_id = p_game_id) < game.max_players then
        update public.games set status = 'open' where id = p_game_id;
      end if;
    when 'transfer' then
      if p_player_id is null or p_player_id = caller_id then
        raise exception '请选择其他已报名球友';
      end if;
      perform 1 from public.registrations
      where game_id = p_game_id and player_id = p_player_id
      for key share;
      if not found then
        raise exception '该球友已不在报名名单中';
      end if;
      update public.games set host_id = p_player_id where id = p_game_id;
    else
      raise exception '未知的球局操作';
  end case;
end;
$$;

alter function public.manage_game(uuid, text, uuid) owner to postgres;
revoke all on function public.manage_game(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.manage_game(uuid, text, uuid) to authenticated;

-- 让房主和报名球友的 Realtime 订阅能收到取消状态；前端列表会过滤已取消球局。
drop policy if exists "game members see cancelled status" on public.games;
create policy "game members see cancelled status"
  on public.games for select to authenticated
  using (
    status = 'cancelled' and (
      host_id = (select auth.uid()) or exists (
        select 1 from public.registrations as registration
        where registration.game_id = games.id and registration.player_id = (select auth.uid())
      )
    )
  );

-- 已解散球局的聊天封存，已移除成员也失去读取和发言权限。
drop policy if exists "game members read messages" on public.game_messages;
create policy "game members read messages"
  on public.game_messages for select to authenticated
  using (
    exists (
      select 1 from public.registrations as registration
      join public.games as game on game.id = registration.game_id
      where registration.game_id = game_messages.game_id
        and registration.player_id = (select auth.uid())
        and game.status <> 'cancelled'
    )
  );

drop policy if exists "game members send messages" on public.game_messages;
create policy "game members send messages"
  on public.game_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid()) and exists (
      select 1 from public.registrations as registration
      join public.games as game on game.id = registration.game_id
      where registration.game_id = game_messages.game_id
        and registration.player_id = (select auth.uid())
        and game.status <> 'cancelled'
    )
  );

notify pgrst, 'reload schema';
commit;
