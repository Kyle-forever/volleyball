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
