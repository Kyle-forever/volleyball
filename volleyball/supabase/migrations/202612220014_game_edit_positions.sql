begin;

-- 房主在球局发布后修改时间、地点和场地；仍只允许 open/full 状态。
create or replace function public.update_game_details(
  p_game_id uuid,
  p_starts_at timestamptz,
  p_venue text,
  p_indoor boolean,
  p_court_ids text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  game public.games%rowtype;
  cleaned_venue text := nullif(btrim(coalesce(p_venue, '')), '');
  courts text[] := coalesce(p_court_ids, array[]::text[]);
  primary_court text;
begin
  if caller_id is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into game
  from public.games
  where id = p_game_id
  for update;

  if not found then
    raise exception '球局不存在';
  end if;
  if game.host_id is distinct from caller_id then
    raise exception '只有当前房主可以修改球局' using errcode = '42501';
  end if;
  if game.status not in ('open', 'full') then
    raise exception '球局已关闭';
  end if;
  if p_starts_at is null then
    raise exception '请选择有效的开始时间';
  end if;
  if cardinality(courts) < 1
     or cardinality(courts) > 3
     or not (courts <@ array['west', 'middle', 'east']::text[])
     or cardinality(courts) <> (select count(distinct item) from unnest(courts) as t(item)) then
    raise exception '请选择 1-3 块不同的有效场地';
  end if;
  if cleaned_venue is not null and char_length(cleaned_venue) > 80 then
    raise exception '地点最多填写 80 个字';
  end if;
  if game.sport <> 'volleyball' and cleaned_venue is null then
    raise exception '请填写具体地点';
  end if;

  primary_court := case courts[1]
    when 'west' then '西侧球场'
    when 'middle' then '中间球场'
    when 'east' then '东侧球场'
  end;

  update public.games
  set starts_at = p_starts_at,
      venue = cleaned_venue,
      indoor = coalesce(p_indoor, false),
      court_ids = courts,
      court = primary_court
  where id = p_game_id;
end;
$$;

alter function public.update_game_details(uuid, timestamptz, text, boolean, text[]) owner to postgres;
revoke all on function public.update_game_details(uuid, timestamptz, text, boolean, text[]) from public, anon, authenticated;
grant execute on function public.update_game_details(uuid, timestamptz, text, boolean, text[]) to authenticated;

-- 已报名球友在确定球局后修改自己的排球位置（至少 1 个、最多 6 个且不重复）。
create or replace function public.update_my_game_position(
  p_game_id uuid,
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
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into game
  from public.games
  where id = p_game_id
  for update;

  if not found then
    raise exception '球局不存在';
  end if;
  if game.status not in ('open', 'full') then
    raise exception '球局已关闭';
  end if;
  if not exists (
    select 1 from public.registrations
    where game_id = p_game_id and player_id = player
  ) then
    raise exception '你还没有报名这场球局';
  end if;
  if game.sport <> 'volleyball' then
    raise exception '只有排球球局可以调整位置';
  end if;
  if cardinality(choices) < 1
     or cardinality(choices) > 6
     or not (choices <@ array['receiver', 'outside', 'middle', 'setter', 'libero', 'opposite']::text[])
     or cardinality(choices) <> (select count(distinct item) from unnest(choices) as t(item)) then
    raise exception '请选择 1-6 个不同的有效排球位置';
  end if;

  update public.registrations
  set preferred_position = choices[1],
      preferred_positions = choices
  where game_id = p_game_id and player_id = player;
end;
$$;

alter function public.update_my_game_position(uuid, text[]) owner to postgres;
revoke all on function public.update_my_game_position(uuid, text[]) from public, anon, authenticated;
grant execute on function public.update_my_game_position(uuid, text[]) to authenticated;

notify pgrst, 'reload schema';
commit;
