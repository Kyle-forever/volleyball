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
