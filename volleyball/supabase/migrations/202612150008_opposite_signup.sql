begin;

alter table public.registrations
  add column if not exists preferred_positions text[] not null default '{}';

create or replace function public.join_game(
  p_game_id uuid,
  p_position text,
  p_positions text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  player uuid := auth.uid();
  game public.games%rowtype;
  choices text[] := coalesce(p_positions, array[]::text[]);
begin
  if player is null then
    raise exception '请先登录再报名' using errcode = '42501';
  end if;

  select * into game
  from public.games
  where id = p_game_id and status = 'open'
  for update;

  if not found then
    raise exception '球局不存在或已关闭';
  end if;

  if exists (
    select 1 from public.registrations where game_id = p_game_id and player_id = player
  ) then
    return;
  end if;

  if game.sport = 'volleyball' then
    if cardinality(choices) > 6
       or not (choices <@ array['receiver', 'outside', 'middle', 'setter', 'libero', 'opposite']::text[])
       or cardinality(choices) <> (select count(distinct choice) from unnest(choices) as item(choice)) then
      raise exception '请选择不同的有效排球位置';
    end if;
    if game.host_id <> player and cardinality(choices) < 2 then
      raise exception '请至少选择两个排球位置';
    end if;
  else
    choices := array[]::text[];
  end if;

  if (select count(*) from public.registrations where game_id = p_game_id) >= game.max_players then
    raise exception '球局已满';
  end if;

  insert into public.profiles(id, nickname)
  values (player, coalesce(nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'nickname'), ''), '球友'))
  on conflict (id) do nothing;

  insert into public.registrations(game_id, player_id, preferred_position, preferred_positions)
  values (p_game_id, player, choices[1], choices)
  on conflict (game_id, player_id) do nothing;
end;
$$;

-- 保留旧签名供发起人自动加入，以及旧版本的非排球报名使用。
create or replace function public.join_game(p_game_id uuid, p_position text default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  select public.join_game(p_game_id, p_position, null::text[]);
$$;

alter function public.join_game(uuid, text, text[]) owner to postgres;
revoke execute on function public.join_game(uuid, text, text[]) from public, anon;
grant execute on function public.join_game(uuid, text, text[]) to authenticated;
revoke execute on function public.join_game(uuid, text) from public, anon;
grant execute on function public.join_game(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
