import { it, expect } from 'vitest';
import { createDefaultDraft } from './draft';
import { buildPlan } from './plan';
import { applyTeams, balance, changePlayerPosition, courtOrder, gaps, shuffle, spots, suggestedRoles, swap } from './court';
import type { PlayerInput, PositionId } from './types';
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
it('手动修改球员位置会更新主位置、角色统计与缺口', () => {
  const base = applyTeams(plan, [players.slice(0, 4), players.slice(4)]);
  const changed = applyTeams(base, changePlayerPosition(base.teams, '0', 'libero'));
  const player = changed.teams.flatMap((team) => team.players).find((item) => item.id === '0');
  expect(player?.positions).toEqual(['libero']);
  expect(changed.teams[0].roleCounts.libero).toBe(1);
  expect(changed.teams[0].roleCounts.setter).toBe(1);
  expect(gaps([player!])).toEqual(['二传']);
});
it('不同人数轮转不重叠且一圈后归位', () => {
  for (let i = 2; i <= 8; i++) {
    expect(new Set(spots(i, 1)).size).toBe(i);
    expect(spots(i, i)).toEqual(spots(i, 0));
  }
});

function makePlayers(roles: PositionId[]): PlayerInput[] {
  return roles.map((role, index) => ({
    id: `${role}-${index}`,
    name: role,
    skill: 3,
    positions: [role],
    source: 'registration',
  }));
}

function zonesOf(players: PlayerInput[]): Record<string, number> {
  const order = courtOrder(players, 6);
  const path = spots(6, 0);
  const zoneBySlot = [4, 3, 2, 5, 6, 1];
  return Object.fromEntries(
    players.map((player, index) => {
      const slot = path[order[index]!]!;
      return [player.id, zoneBySlot[slot]!];
    }),
  );
}

it('有副攻时按二传2、副攻3、接应1、主攻4、自由人6、一传5站位', () => {
  const players = makePlayers(['outside', 'middle', 'setter', 'opposite', 'receiver', 'libero']);
  expect(zonesOf(players)).toEqual({
    'outside-0': 4,
    'middle-1': 3,
    'setter-2': 2,
    'opposite-3': 1,
    'receiver-4': 5,
    'libero-5': 6,
  });
});

it('无副攻但有接应时二传3、接应2，一传和自由人留在后排', () => {
  const players = makePlayers(['setter', 'opposite', 'outside', 'receiver', 'libero', 'receiver']);
  expect(zonesOf(players)).toEqual({
    'setter-0': 3,
    'opposite-1': 2,
    'outside-2': 4,
    'receiver-3': 5,
    'libero-4': 6,
    'receiver-5': 1,
  });
});

it('没有接应和副攻时仍保持主攻4号位，自由人优先6号位', () => {
  const players = makePlayers(['outside', 'setter', 'receiver', 'libero']);
  const zones = zonesOf(players);
  expect(zones['outside-0']).toBe(4);
  expect(zones['setter-1']).toBe(3);
  expect(zones['receiver-2']).toBe(5);
  expect(zones['libero-3']).toBe(6);
});
