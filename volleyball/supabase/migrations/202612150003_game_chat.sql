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
