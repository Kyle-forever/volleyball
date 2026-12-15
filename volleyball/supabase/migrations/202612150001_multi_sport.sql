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
