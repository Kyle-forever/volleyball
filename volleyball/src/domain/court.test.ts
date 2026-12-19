import { it, expect } from 'vitest';
import { createDefaultDraft } from './draft';
import { buildPlan } from './plan';
import { applyTeams, balance, gaps, shuffle, spots, suggestedRoles, swap } from './court';
import type { PlayerInput } from './types';
const draft = { ...createDefaultDraft(), targetPlayers: 8, maxCourts: 1 };
const players: PlayerInput[] = Array.from({ length: 8 }, (_, i) => ({
  id: String(i),
  name: String(i),
  skill: i < 4 ? 5 : 1,
  positions: i % 2 ? ['receiver'] : ['setter'],
  source: 'registration',
}));
const plan = buildPlan({ draft, players });
it('跨队交换后重算均值并保留原排期与名单', () => {
  const rows = [players.slice(0, 4), players.slice(4)];
  const base = applyTeams(plan, rows);
  const changed = applyTeams(base, swap(base.teams, '0', '5'));
  expect(changed.teams.map((t) => t.averageSkill)).toEqual([4, 2]);
  expect(changed.teams[0].roleCounts.setter).toBe(1);
  expect(changed.rotation).toEqual(base.rotation);
  expect(base.teams[0].players[0].id).toBe('0');
  expect(changed.signature).not.toBe(base.signature);
  expect(applyTeams(base, balance(base.teams)).teams.map((t) => t.averageSkill)).toEqual([3, 3]);
});
it('重分保留全部成员，离场后重算不补假人', () => {
  expect(
    shuffle(plan.teams)
      .flat()
      .map((p) => p.id)
      .sort(),
  ).toEqual(players.map((p) => p.id));
  const reduced = buildPlan({ draft, players: players.slice(1) });
  expect(
    reduced.teams
      .flatMap((t) => t.players)
      .map((p) => p.id)
      .sort(),
  ).toEqual(players.slice(1).map((p) => p.id));
});
it('兼任二传与防守不能重复占位', () => {
  const multi: PlayerInput = { ...players[0], positions: ['receiver', 'setter'] };
  expect(gaps([multi])).toHaveLength(1);
  expect(gaps([multi, players[1]])).toEqual([]);
  expect(suggestedRoles([multi, players[1]])).toEqual(['setter', 'receiver']);
});
it('不同人数轮转不重叠且一圈后归位', () => {
  for (let i = 2; i <= 8; i++) {
    expect(new Set(spots(i, 1)).size).toBe(i);
    expect(spots(i, i)).toEqual(spots(i, 0));
  }
});
