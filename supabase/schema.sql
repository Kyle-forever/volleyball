-- 野球局 Supabase schema
-- 在 Supabase SQL Editor 中执行；重复执行是安全的。
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null default '球友',
  preferred_positions text[] not null default '{}',
  skill_level text not null default '随和打',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 60),
  starts_at timestamptz not null,
  court text not null check (court in ('西侧球场', '中间球场', '东侧球场')),
  max_players integer not null check (max_players between 2 and 96),
  skill_level text not null default '随和打',
  sport text not null default 'volleyball',
  venue text,
  indoor boolean not null default false,
  racket_format text,
  duration_min integer not null default 120,
  court_ids text[],
  court_type text,
  status text not null default 'open' check (status in ('open', 'full', 'cancelled', 'finished')),
  constraint games_sport_check check (sport in ('volleyball', 'football', 'basketball', 'tableTennis', 'tennis', 'badminton')),
  constraint games_venue_check check (sport = 'volleyball' or nullif(btrim(venue), '') is not null),
  constraint games_racket_format_check check (racket_format is null or racket_format in ('singles', 'doubles')),
  constraint games_court_type_check check (court_type is null or court_type in ('half', 'full')),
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

-- 容量安全的报名：select ... for update 锁住球局行，并发报名不会超员
create or replace function public.join_game(p_game_id uuid, p_position text default null)
returns void language plpgsql security invoker set search_path = public as $$
declare g public.games%rowtype;
begin
  select * into g from public.games where id = p_game_id and status = 'open' for update;
  if not found then raise exception '球局不存在或已关闭'; end if;
  if (select count(*) from public.registrations where game_id = p_game_id) >= g.max_players then
    raise exception '球局已满';
  end if;
  insert into public.registrations(game_id, player_id, preferred_position)
  values (p_game_id, auth.uid(), p_position)
  on conflict (game_id, player_id) do nothing;
end; $$;

create or replace function public.leave_game(p_game_id uuid)
returns void language sql security invoker set search_path = public as $$
  delete from public.registrations where game_id = p_game_id and player_id = auth.uid();
$$;

grant execute on function public.join_game(uuid, text) to authenticated;
grant execute on function public.leave_game(uuid) to authenticated;
