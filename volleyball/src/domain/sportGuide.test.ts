import { describe, it, expect } from 'vitest';
import type { Game, SessionUser } from '../data/games';
import { pickGame, nextOutdoorTime } from './sportGuide';
const now = Date.parse('2026-12-15T07:00');
const game: Game = {
  id: '1',
  title: '测试局',
  maxPlayers: 12,
  status: 'open',
  hostId: null,
  registrations: [],
  court: 'west',
  startsAt: '2026-12-15T08:00',
};
const user: SessionUser = { id: 'u', name: '测试', username: 'test', preferredPositions: ['opposite'] };
const series = {
  time: ['08', '09', '10', '11', '12'].map((h) => '2026-12-15T' + h + ':00'),
  temperature: [-8, -2, 7, 8, 9],
  wind: [2, 2, 2, 2, 2],
  gust: [5, 5, 5, 5, 5],
  precip: [0, 0, 0, 0, 0],
};
describe('排球运动助理', () => {
  it('过滤过期、已满、取消和其他运动', () =>
    expect(
      pickGame(
        [
          { ...game, status: 'full' },
          { ...game, status: 'cancelled' },
          { ...game, sport: 'football' },
          { ...game, startsAt: '2026-12-14T14:00' },
        ],
        user,
        null,
        now,
      ),
    ).toBeUndefined());
  it('已报名的满员场次优先提醒', () =>
    expect(pickGame([game, { ...game, status: 'full', id: '2', hostId: 'u' }], user, null, now)?.game.id).toBe('2'));
  it('只在能增加覆盖时推荐接应', () => {
    const filled = { ...game, registrations: [{ playerId: 'other', name: '球友', position: 'opposite' as const }] };
    expect(pickGame([filled], user, null, now)?.role).toBeFalsy();
    expect(pickGame([filled, { ...game, id: '2', startsAt: series.time[1] }], user, null, now)?.role).toBe('接应');
  });
  it('低温时优先室内，也能找到更暖的草稿时间', () => {
    expect(pickGame([game], user, series, now)?.weather.verdict).toBe('caution');
    expect(pickGame([game, { ...game, id: '2', indoor: true }], user, series, now)?.game.id).toBe('2');
    expect(nextOutdoorTime(series, 120, now)).toBe(series.time[2]);
  });
  it('预报缺失时不编造替代时间', () => expect(nextOutdoorTime(null, 120, now)).toBeUndefined());
});
