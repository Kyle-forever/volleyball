import { describe, expect, it } from 'vitest';
import { applyTeams } from './court';
import { createDefaultDraft } from './draft';
import {
  buildLineupSnapshot,
  canAdjustPlayer,
  canSwapPlayer,
  lineupsDiffer,
  parseLineupTeams,
  resolveLineup,
  rosterIdsOf,
} from './lineup';
import { buildPlan } from './plan';
import type { PlayerInput } from './types';

function makePlayers(count: number): PlayerInput[] {
  return Array.from({ length: count }, (_, index) => ({
    id: 'p' + index,
    name: '球友' + index,
    skill: ((index % 5) + 1) as PlayerInput['skill'],
    positions: [index % 2 ? 'setter' : 'receiver'],
    source: 'registration',
  }));
}

function makePlan(count = 12) {
  const draft = {
    ...createDefaultDraft(new Date('2026-12-25T18:30:00')),
    targetPlayers: count,
    courtIds: ['west' as const, 'middle' as const],
    maxCourts: 2,
  };
  return buildPlan({ draft, players: makePlayers(count) });
}

describe('正式阵容：发布、恢复与失效', () => {
  it('发布快照保留队伍顺序与站位顺序，并按名单恢复出正式阵容', () => {
    const base = makePlan();
    const edited = applyTeams(base, [base.teams[0].players.slice().reverse(), base.teams[1].players.slice().reverse()]);
    const snapshot = buildLineupSnapshot('game-1', edited, { id: 'host', name: '队长' }, '2026-12-22T09:00:00Z');
    const roster = rosterIdsOf(base.teams.flatMap((team) => team.players));

    expect(snapshot.teams[0].map((player) => player.id)).toEqual(edited.teams[0].players.map((player) => player.id));
    expect(snapshot.rosterIds).toEqual(roster);
    const resolved = resolveLineup(base, snapshot, roster);
    expect(resolved.status).toBe('official');
    expect(resolved.plan.teams.map((team) => team.players.map((player) => player.id))).toEqual(
      edited.teams.map((team) => team.players.map((player) => player.id)),
    );
    expect(resolved.plan.signature).toBe(edited.signature);
  });

  it('报名名单变化后正式阵容失效并回退到最新自动分队', () => {
    const base = makePlan();
    const snapshot = buildLineupSnapshot('game-1', base, { id: 'host', name: '队长' });
    const roster = rosterIdsOf(base.teams.flatMap((team) => team.players));

    const resolved = resolveLineup(base, snapshot, [...roster, 'new-player']);
    expect(resolved.status).toBe('stale');
    expect(resolved.plan.signature).toBe(base.signature);
  });

  it('快照里重复出现同一球员时视为无效，不覆盖自动分队', () => {
    const base = makePlan();
    const snapshot = buildLineupSnapshot('game-1', base, { id: 'host', name: '队长' });
    const duplicated = [
      [snapshot.teams[0][0], snapshot.teams[0][0]],
      ...snapshot.teams.slice(1).map((team) => team.slice()),
    ];
    const roster = rosterIdsOf(base.teams.flatMap((team) => team.players));

    const resolved = resolveLineup(base, { ...snapshot, teams: duplicated }, roster);
    expect(resolved.status).toBe('stale');
    expect(resolved.plan.signature).toBe(base.signature);
  });

  it('损坏的球员数据返回 null，不会污染页面', () => {
    expect(parseLineupTeams([[{ id: 'p1', name: '球友', skill: 3, positions: [] }]])).toBeNull();
    expect(parseLineupTeams([[{ id: 'p1', name: '球友', skill: 9, positions: ['setter'] }]])).toBeNull();
    expect(parseLineupTeams([])).toBeNull();
    expect(
      parseLineupTeams([
        [
          { id: 'p1', name: '球友', skill: 3, positions: ['setter'], source: 'registration' },
          { id: 'p2', name: '球友2', skill: 2, positions: ['receiver', 'flexible'], source: 'estimated' },
        ],
      ]),
    ).not.toBeNull();
  });

  it('能识别球员换位、位置或水平调整，未修改时返回 false', () => {
    const base = makePlan();
    expect(lineupsDiffer(base, base)).toBe(false);
    const swapped = applyTeams(base, [base.teams[0].players.slice().reverse(), base.teams[1].players.slice()]);
    expect(lineupsDiffer(swapped, base)).toBe(true);
    const positioned = applyTeams(base, [
      base.teams[0].players.map((player, index) =>
        index === 0 ? { ...player, positions: ['libero' as const] } : player,
      ),
      base.teams[1].players.slice(),
    ]);
    expect(lineupsDiffer(positioned, base)).toBe(true);
  });
});

describe('正式阵容：队员自调权限', () => {
  const plan = makePlan(4);

  it('普通成员只能调整自己，房主可以调整所有人', () => {
    const first = plan.teams[0].players[0];
    const teammate = plan.teams[0].players[1];
    const opponent = plan.teams[1].players[0];
    expect(canAdjustPlayer(first.id, first.id, false)).toBe(true);
    expect(canAdjustPlayer(teammate.id, first.id, false)).toBe(false);
    expect(canAdjustPlayer(undefined, first.id, false)).toBe(false);
    expect(canAdjustPlayer(opponent.id, first.id, true)).toBe(true);
  });

  it('普通成员只能与同队球员换位，不能改到其他队伍', () => {
    const first = plan.teams[0].players[0];
    const teammate = plan.teams[0].players[1];
    const opponent = plan.teams[1].players[0];
    expect(canSwapPlayer(plan.teams, first.id, teammate.id, false)).toBe(true);
    expect(canSwapPlayer(plan.teams, first.id, opponent.id, false)).toBe(false);
    expect(canSwapPlayer(plan.teams, first.id, opponent.id, true)).toBe(true);
    expect(canSwapPlayer(plan.teams, undefined, teammate.id, false)).toBe(false);
  });
});
