begin;

alter table public.games
  add column if not exists court_type text;

alter table public.games
  drop constraint if exists games_max_players_check,
  drop constraint if exists games_court_type_check,
  add constraint games_max_players_check check (max_players between 2 and 96),
  add constraint games_court_type_check check (court_type is null or court_type in ('half', 'full'));

commit;
