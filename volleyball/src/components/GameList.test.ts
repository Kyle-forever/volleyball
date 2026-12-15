import { describe, expect, it } from 'vitest';
import type { Game } from '../data/games';
import { selectGames } from './GameList';

function makeGame(id: string, sport: Game['sport'], startsAt: string): Game {
  return {
    id,
    title: id,
    startsAt,
    court: 'west',
    maxPlayers: 12,
    status: 'open',
    hostId: null,
    registrations: [],
    sport,
  };
}

const games = [
  makeGame('volleyball-game', 'volleyball', '2026-12-15T19:00'),
  makeGame('basketball-game', 'basketball', '2026-12-15T18:00'),
  makeGame('football-game', 'football', '2026-12-15T20:00'),
];

describe('球局按运动筛选', () => {
  it('锁定运动后只返回这一项运动的球局', () => {
    expect(selectGames(games, { sport: 'basketball' }).map((game) => game.id)).toEqual(['basketball-game']);
  });

  it('未指定运动时返回全部球局并按时间排序', () => {
    expect(selectGames(games).map((game) => game.id)).toEqual(['basketball-game', 'volleyball-game', 'football-game']);
  });
});
