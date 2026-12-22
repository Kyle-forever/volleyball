-- 全新 Supabase 项目一次性初始化脚本
-- 在 SQL Editor 中新建查询，粘贴本文件全部内容并运行。旧项目增量更新请按 migrations 顺序执行。

-- ===== schema.sql =====
-- 野球局 Supabase schema
-- 在 Supabase SQL Editor 中执行；重复执行是安全的。
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  nickname text not null default '球友',
  preferred_positions text[] not null default '{}',
  skill_level text not null default '随和打',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists username text;

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 60),
  starts_at timestamptz not null,
  court text not null check (court in ('西侧球场', '中间球场', '东侧球场')),
  max_players integer not null check (max_players between 4 and 36),
  skill_level text not null default '随和打',
  status text not null default 'open' check (status in ('open', 'full', 'cancelled', 'finished')),
  created_at timestamptz not null default now()
);

create table if not exists public.registrations (
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  preferred_position text,
  created_at timestamptz not null default now(),
  primary key (game_id, player_id)
);

alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.registrations enable row level security;

-- 资料：所有人可读，本人可写
drop policy if exists "profiles readable by everyone" on public.profiles;
drop policy if exists "players create own profile" on public.profiles;
drop policy if exists "players update own profile" on public.profiles;
create policy "profiles readable by everyone" on public.profiles for select using (true);
create policy "players create own profile" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "players update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- 账户名登录：注册时由 auth.users 触发器写入小写账户名，唯一索引兜底防止重复。
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, nickname, username)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'nickname'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
      '球友'
    ),
    nullif(lower(btrim(new.raw_user_meta_data ->> 'username')), '')
  )
  on conflict (id) do update
    set username = coalesce(public.profiles.username, excluded.username);
  return new;
end;
$$;

alter function public.handle_new_user_profile() owner to postgres;
revoke all on function public.handle_new_user_profile() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();

-- 球局：未取消的公开可读，只有主办人能改
drop policy if exists "open games readable by everyone" on public.games;
drop policy if exists "signed in players create games" on public.games;
drop policy if exists "hosts update own games" on public.games;
drop policy if exists "hosts cancel own games" on public.games;
create policy "open games readable by everyone" on public.games for select using (status <> 'cancelled');
create policy "signed in players create games" on public.games for insert to authenticated with check (host_id = auth.uid());
create policy "hosts update own games" on public.games for update to authenticated using (host_id = auth.uid()) with check (host_id = auth.uid());
create policy "hosts cancel own games" on public.games for delete to authenticated using (host_id = auth.uid());

-- 报名：公开可读，只能报自己、退自己
drop policy if exists "registrations readable by everyone" on public.registrations;
drop policy if exists "players join as themselves" on public.registrations;
drop policy if exists "players leave themselves" on public.registrations;
create policy "registrations readable by everyone" on public.registrations for select using (true);
create policy "players join as themselves" on public.registrations for insert to authenticated with check (player_id = auth.uid());
create policy "players leave themselves" on public.registrations for delete to authenticated using (player_id = auth.uid());

create index if not exists games_starts_at_idx on public.games (starts_at) where status = 'open';
create index if not exists registrations_game_id_idx on public.registrations (game_id);
create unique index if not exists profiles_username_unique
  on public.profiles (lower(username))
  where username is not null;

-- 容量安全的报名：select ... for update 锁住球局行，并发报名不会超员。
--
-- 必须用 security definer，不能用 security invoker：
-- 在 security invoker 下，SELECT ... FOR UPDATE 除了 SELECT 策略还要通过 UPDATE 的 RLS 策略，
-- 而 games 的 UPDATE 策略只允许主办人（host_id = auth.uid()）。非主办人锁行时这一行会被
-- RLS 过滤掉，于是 `not found`，误报“球局不存在或已关闭”——这就是“别人能看到球局、点报名却
-- 提示不存在”的原因。改为 definer 后由函数内部显式校验登录、状态与容量，RLS 不再参与锁行。
create or replace function public.join_game(p_game_id uuid, p_position text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.games%rowtype;
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception '请先登录再报名';
  end if;
  select * into g from public.games where id = p_game_id and status = 'open' for update;
  if not found then raise exception '球局不存在或已关闭'; end if;
  if (select count(*) from public.registrations where game_id = p_game_id) >= g.max_players then
    raise exception '球局已满';
  end if;
  if exists (
    select 1 from public.registrations where game_id = p_game_id and player_id = uid
  ) then
    return;
  end if;
  insert into public.registrations(game_id, player_id, preferred_position)
  values (p_game_id, uid, p_position);
end; $$;

-- 退出报名走 RLS 就够了（只能删自己那条），保持 invoker，但同样收紧执行权限。
create or replace function public.leave_game(p_game_id uuid)
returns void language sql security invoker set search_path = public as $$
  delete from public.registrations where game_id = p_game_id and player_id = auth.uid();
$$;

-- 函数默认对 PUBLIC 授予 execute。definer 函数必须显式收回，再只授给已登录用户，
-- 否则匿名请求也能执行它以函数所有者身份写报名表。
revoke all on function public.join_game(uuid, text) from public, anon;
revoke all on function public.leave_game(uuid) from public, anon;
grant execute on function public.join_game(uuid, text) to authenticated;
grant execute on function public.leave_game(uuid) to authenticated;

-- ===== 202612150001_multi_sport.sql =====
begin;

alter table public.games
  add column if not exists sport text not null default 'volleyball',
  add column if not exists venue text,
  add column if not exists indoor boolean not null default false,
  add column if not exists racket_format text,
  add column if not exists duration_min integer not null default 120,
  add column if not exists court_ids text[];

alter table public.games
  drop constraint if exists games_max_players_check,
  drop constraint if exists games_sport_check,
  drop constraint if exists games_venue_check,
  drop constraint if exists games_racket_format_check,
  add constraint games_max_players_check check (max_players between 2 and 36),
  add constraint games_sport_check check (sport in ('volleyball', 'football', 'basketball', 'tableTennis', 'tennis', 'badminton')),
  add constraint games_venue_check check (sport = 'volleyball' or nullif(btrim(venue), '') is not null),
  add constraint games_racket_format_check check (racket_format is null or racket_format in ('singles', 'doubles'));

commit;

-- ===== 202612150003_game_chat.sql =====
begin;

create table if not exists public.game_messages (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default now()
);

create index if not exists game_messages_game_created_idx
  on public.game_messages (game_id, created_at desc, id desc);

alter table public.game_messages enable row level security;

revoke all on public.game_messages from public, anon, authenticated;
grant select on public.game_messages to authenticated;
grant insert (game_id, body) on public.game_messages to authenticated;

drop policy if exists "game members read messages" on public.game_messages;
create policy "game members read messages"
  on public.game_messages for select to authenticated
  using (
    exists (
      select 1 from public.registrations as registration
      where registration.game_id = game_messages.game_id
        and registration.player_id = (select auth.uid())
    )
  );

drop policy if exists "game members send messages" on public.game_messages;
create policy "game members send messages"
  on public.game_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid()) and exists (
      select 1 from public.registrations as registration
      where registration.game_id = game_messages.game_id
        and registration.player_id = (select auth.uid())
    )
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_messages'
     ) then
    alter publication supabase_realtime add table public.game_messages;
  end if;
end;
$$;

commit;

-- ===== 202612150004_multi_position_signup.sql =====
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

-- ===== 202612150005_court_type.sql =====
begin;

alter table public.games
  add column if not exists court_type text;

alter table public.games
  drop constraint if exists games_max_players_check,
  drop constraint if exists games_court_type_check,
  add constraint games_max_players_check check (max_players between 2 and 96),
  add constraint games_court_type_check check (court_type is null or court_type in ('half', 'full'));

commit;

-- ===== 202612150006_game_host_controls.sql =====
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

-- ===== 202612150007_username_login.sql =====
begin;

-- 账户名登录使用固定域名下的内部邮箱作为 Supabase Auth 身份；
-- profiles.username 保存展示/查询用的规范化账户名，并由唯一索引防止重复。
alter table public.profiles
  add column if not exists username text;

create unique index if not exists profiles_username_unique
  on public.profiles (lower(username))
  where username is not null;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, nickname, username)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'nickname'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
      '球友'
    ),
    nullif(lower(btrim(new.raw_user_meta_data ->> 'username')), '')
  )
  on conflict (id) do update
    set username = coalesce(public.profiles.username, excluded.username);
  return new;
end;
$$;

alter function public.handle_new_user_profile() owner to postgres;
revoke all on function public.handle_new_user_profile() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();

notify pgrst, 'reload schema';
commit;

-- ===== 前端 Data API 权限 =====
grant usage on schema public to anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant select on public.games to anon, authenticated;
grant insert, update, delete on public.games to authenticated;
grant select on public.registrations to anon, authenticated;
grant insert, delete on public.registrations to authenticated;
notify pgrst, 'reload schema';

-- ===== 202612150009_profile_images.sql =====
begin;

alter table public.profiles
  add column if not exists avatar_url text,
  add column if not exists cover_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-images',
  'profile-images',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "profile images public read" on storage.objects;
drop policy if exists "profile images own upload" on storage.objects;
drop policy if exists "profile images own update" on storage.objects;
drop policy if exists "profile images own delete" on storage.objects;

create policy "profile images public read" on storage.objects
  for select using (bucket_id = 'profile-images');

create policy "profile images own upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "profile images own update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "profile images own delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ===== 202612150010_community.sql =====
create table if not exists public.forum_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  sport text check (sport in ('volleyball', 'football', 'basketball', 'tableTennis', 'tennis', 'badminton')),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  body text not null check (char_length(btrim(body)) between 2 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists forum_posts_created_at_idx on public.forum_posts (created_at desc);
create index if not exists forum_posts_author_id_idx on public.forum_posts (author_id);

create table if not exists public.forum_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.forum_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists forum_comments_post_id_idx on public.forum_comments (post_id, created_at);

create table if not exists public.forum_post_likes (
  post_id uuid not null references public.forum_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint friendships_not_self check (requester_id <> addressee_id),
  constraint friendships_unique_pair unique (requester_id, addressee_id)
);

create unique index if not exists friendships_pair_unique_idx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_requester_idx on public.friendships (requester_id);
create index if not exists friendships_addressee_idx on public.friendships (addressee_id);

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint direct_messages_not_self check (sender_id <> recipient_id)
);

create index if not exists direct_messages_pair_idx
  on public.direct_messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), created_at);

alter table public.forum_posts enable row level security;
alter table public.forum_comments enable row level security;
alter table public.forum_post_likes enable row level security;
alter table public.friendships enable row level security;
alter table public.direct_messages enable row level security;

grant select on public.forum_posts, public.forum_comments, public.forum_post_likes to anon, authenticated;
grant select, insert, update, delete on public.forum_posts to authenticated;
grant select, insert, delete on public.forum_comments to authenticated;
grant select, insert, delete on public.forum_post_likes to authenticated;
grant select, insert, update, delete on public.friendships to authenticated;
grant select, insert on public.direct_messages to authenticated;
revoke update on public.direct_messages from authenticated;
grant update (read_at) on public.direct_messages to authenticated;

drop policy if exists "forum posts readable by everyone" on public.forum_posts;
drop policy if exists "auth users create forum posts" on public.forum_posts;
drop policy if exists "authors update forum posts" on public.forum_posts;
drop policy if exists "authors delete forum posts" on public.forum_posts;

create policy "forum posts readable by everyone" on public.forum_posts
  for select using (true);

create policy "auth users create forum posts" on public.forum_posts
  for insert to authenticated
  with check (author_id = auth.uid());

create policy "authors update forum posts" on public.forum_posts
  for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid());

create policy "authors delete forum posts" on public.forum_posts
  for delete to authenticated
  using (author_id = auth.uid());

drop policy if exists "forum comments readable by everyone" on public.forum_comments;
drop policy if exists "auth users create forum comments" on public.forum_comments;
drop policy if exists "authors delete forum comments" on public.forum_comments;

create policy "forum comments readable by everyone" on public.forum_comments
  for select using (true);

create policy "auth users create forum comments" on public.forum_comments
  for insert to authenticated
  with check (author_id = auth.uid());

create policy "authors delete forum comments" on public.forum_comments
  for delete to authenticated
  using (author_id = auth.uid());

drop policy if exists "forum likes readable by everyone" on public.forum_post_likes;
drop policy if exists "auth users like forum posts" on public.forum_post_likes;
drop policy if exists "users remove own forum likes" on public.forum_post_likes;

create policy "forum likes readable by everyone" on public.forum_post_likes
  for select using (true);

create policy "auth users like forum posts" on public.forum_post_likes
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "users remove own forum likes" on public.forum_post_likes
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "friendships visible to participants" on public.friendships;
drop policy if exists "auth users send friend requests" on public.friendships;
drop policy if exists "addressees respond to friend requests" on public.friendships;
drop policy if exists "participants delete friendships" on public.friendships;

create policy "friendships visible to participants" on public.friendships
  for select to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

create policy "auth users send friend requests" on public.friendships
  for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending');

create policy "addressees respond to friend requests" on public.friendships
  for update to authenticated
  using (addressee_id = auth.uid() and status = 'pending')
  with check (addressee_id = auth.uid() and status in ('pending', 'accepted'));

create policy "participants delete friendships" on public.friendships
  for delete to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "direct messages visible to participants" on public.direct_messages;
drop policy if exists "friends send direct messages" on public.direct_messages;
drop policy if exists "recipients mark direct messages read" on public.direct_messages;

create policy "direct messages visible to participants" on public.direct_messages
  for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

create policy "friends send direct messages" on public.direct_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1
      from public.friendships f
      where f.status = 'accepted'
        and (
          (f.requester_id = auth.uid() and f.addressee_id = recipient_id)
          or (f.requester_id = recipient_id and f.addressee_id = auth.uid())
        )
    )
  );

create policy "recipients mark direct messages read" on public.direct_messages
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

notify pgrst, 'reload schema';
commit;

-- ===== 202612150011_community_notifications.sql =====
-- 社区提醒：记录用户最后一次查看“我的帖子评论消息”的时间
begin;

create table if not exists public.community_comment_reads (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.community_comment_reads enable row level security;

revoke all on table public.community_comment_reads from anon;
grant select, insert, update on table public.community_comment_reads to authenticated;

drop policy if exists "users read own community notification state" on public.community_comment_reads;
drop policy if exists "users create own community notification state" on public.community_comment_reads;
drop policy if exists "users update own community notification state" on public.community_comment_reads;

create policy "users read own community notification state" on public.community_comment_reads
  for select to authenticated
  using (user_id = auth.uid());

create policy "users create own community notification state" on public.community_comment_reads
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "users update own community notification state" on public.community_comment_reads
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ===== 202612160012_smart_fill_invites.sql =====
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

-- 球局正式阵容：队长发布后全队实时同步。
-- 同一球局只保留一份最新发布版本；报名名单由球局表维护，这里记录发布时的名单用于失效判断。
create table if not exists public.game_lineups (
  game_id uuid primary key references public.games(id) on delete cascade,
  teams jsonb not null,
  roster_ids text[] not null default '{}',
  published_by uuid not null references public.profiles(id) on delete cascade,
  publisher_name text not null default '队长',
  published_at timestamptz not null default now()
);

alter table public.game_lineups enable row level security;

grant select on public.game_lineups to anon, authenticated;
grant insert, update, delete on public.game_lineups to authenticated;

drop policy if exists "lineups readable by everyone" on public.game_lineups;
drop policy if exists "hosts publish own game lineup" on public.game_lineups;
drop policy if exists "hosts update own game lineup" on public.game_lineups;
drop policy if exists "hosts delete own game lineup" on public.game_lineups;

create policy "lineups readable by everyone"
  on public.game_lineups for select
  using (true);

create policy "hosts publish own game lineup"
  on public.game_lineups for insert to authenticated
  with check (
    published_by = auth.uid()
    and exists (
      select 1 from public.games
      where games.id = game_lineups.game_id and games.host_id = auth.uid()
    )
  );

create policy "hosts update own game lineup"
  on public.game_lineups for update to authenticated
  using (
    published_by = auth.uid()
    and exists (
      select 1 from public.games
      where games.id = game_lineups.game_id and games.host_id = auth.uid()
    )
  )
  with check (
    published_by = auth.uid()
    and exists (
      select 1 from public.games
      where games.id = game_lineups.game_id and games.host_id = auth.uid()
    )
  );

create policy "hosts delete own game lineup"
  on public.game_lineups for delete to authenticated
  using (
    published_by = auth.uid()
    and exists (
      select 1 from public.games
      where games.id = game_lineups.game_id and games.host_id = auth.uid()
    )
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_lineups'
     ) then
    alter publication supabase_realtime add table public.game_lineups;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;

-- ===== 202612220014_game_edit_positions.sql =====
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

begin;

-- 已报名球友和球局发起人都可以发布或更新正式阵容；发起人仍可删除。
drop policy if exists "hosts publish own game lineup" on public.game_lineups;
drop policy if exists "hosts update own game lineup" on public.game_lineups;
drop policy if exists "hosts delete own game lineup" on public.game_lineups;
drop policy if exists "participants publish game lineup" on public.game_lineups;
drop policy if exists "participants update game lineup" on public.game_lineups;

create policy "participants publish game lineup"
  on public.game_lineups for insert to authenticated
  with check (
    published_by = auth.uid()
    and exists (
      select 1 from public.games
      where games.id = game_lineups.game_id
        and (
          games.host_id = auth.uid()
          or exists (
            select 1 from public.registrations
            where registrations.game_id = games.id
              and registrations.player_id = auth.uid()
          )
        )
    )
  );

create policy "participants update game lineup"
  on public.game_lineups for update to authenticated
  using (
    exists (
      select 1 from public.games
      where games.id = game_lineups.game_id
        and (
          games.host_id = auth.uid()
          or exists (
            select 1 from public.registrations
            where registrations.game_id = games.id
              and registrations.player_id = auth.uid()
          )
        )
    )
  )
  with check (
    published_by = auth.uid()
    and exists (
      select 1 from public.games
      where games.id = game_lineups.game_id
        and (
          games.host_id = auth.uid()
          or exists (
            select 1 from public.registrations
            where registrations.game_id = games.id
              and registrations.player_id = auth.uid()
          )
        )
    )
  );

create policy "hosts delete own game lineup"
  on public.game_lineups for delete to authenticated
  using (
    published_by = auth.uid()
    and exists (
      select 1 from public.games
      where games.id = game_lineups.game_id and games.host_id = auth.uid()
    )
  );

notify pgrst, 'reload schema';
commit;
