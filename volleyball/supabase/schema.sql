-- 野球局 Supabase schema
-- 在 Supabase SQL Editor 中执行；重复执行是安全的。
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  avatar_url text,
  cover_url text,
  nickname text not null default '球友',
  preferred_positions text[] not null default '{}',
  skill_level text not null default '随和打',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists cover_url text;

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

-- 头像/背景图：Storage 公共桶与本人目录写权限（与迁移 0009 保持一致）。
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
