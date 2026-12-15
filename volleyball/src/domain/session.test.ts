import { describe, expect, it } from 'vitest';
import { createDefaultDraft } from './draft';
import { buildPlan, synthesizePlayers } from './plan';
import {
  createSession,
  executedRounds,
  finishRound,
  finishSession,
  nextRoundIndex,
  openRound,
  presentIds,
  setAllAttendance,
  skipRound,
  startRound,
  summarize,
  toggleAttendance,
  type SessionState,
} from './session';
import type { Plan, RotationRound, TeamAssignment } from './types';

const NOW = new Date('2026-12-07T19:30:00');

function setup(count = 18) {
  const draft = { ...createDefaultDraft(new Date('2026-12-07T10:00:00')), targetPlayers: count };
  const players = synthesizePlayers(draft);
  const plan = buildPlan({ draft, players });
  const ids = players.map((player) => player.id);
  const session = createSession('g-1', plan, ids);
  return { draft, players, plan, session, ids };
}

function runRounds(session: SessionState, plan: Plan, count: number): SessionState {
  let next = session;
  for (let index = 0; index < count; index += 1) {
    next = startRound(next, plan, NOW);
    next = finishRound(next, NOW);
  }
  return next;
}

/** 手工构造一份 3 队轮换方案，用来验证“有人轮休”的口径。 */
function threeTeamPlan(): Plan {
  const roster = (id: string): TeamAssignment => ({
    id,
    label: `${id} 队`,
    players: [
      { id: `${id}1`, name: `${id}1`, positions: ['outside'], skill: 3, source: 'registration' },
      { id: `${id}2`, name: `${id}2`, positions: ['setter'], skill: 3, source: 'registration' },
      { id: `${id}3`, name: `${id}3`, positions: ['middle'], skill: 3, source: 'registration' },
      { id: `${id}4`, name: `${id}4`, positions: ['libero'], skill: 3, source: 'registration' },
    ],
    roleCounts: { receiver: 0, setter: 1, outside: 1, middle: 1, opposite: 0, libero: 1, flexible: 0 },
    averageSkill: 3,
  });
  const slots = ['19:30-19:50', '19:50-20:10', '20:10-20:30'];
  const round = (index: number, home: string, away: string, rest: string): RotationRound => {
    const [start, end] = (slots[index] ?? '19:30-19:50').split('-');
    return {
      index,
      label: `第 ${index + 1} 局`,
      startISO: `2026-12-07T${start}`,
      endISO: `2026-12-07T${end}`,
      matches: [{ courtId: 'west', home, away }],
      resting: [rest],
    };
  };
  return {
    format: { teams: 3, teamSize: 4, courts: 1, idle: 0 },
    teams: [roster('A'), roster('B'), roster('C')],
    rotation: [round(0, 'A', 'B', 'C'), round(1, 'B', 'C', 'A'), round(2, 'C', 'A', 'B')],
    warnings: [],
    reasons: [],
    alternatives: [],
    signature: 'manual-plan',
    generatedAt: '2026-12-07T10:00:00.000Z',
  };
}

describe('签到', () => {
  it('新建执行单时，报名的人默认视为到场', () => {
    const { session, ids } = setup(18);
    expect(session.status).toBe('checkin');
    expect(presentIds(session, ids)).toHaveLength(18);
    expect(session.rounds).toHaveLength(0);
  });

  it('点掉两个人后，到场 16 人、缺场 2 人，方案按到场人数重算', () => {
    const { session, ids, draft, players } = setup(18);
    let next = toggleAttendance(session, ids[0]!);
    next = toggleAttendance(next, ids[1]!);

    expect(presentIds(next, ids)).toHaveLength(16);
    const present = presentIds(next, ids);
    const planAfter = buildPlan({
      draft: { ...draft, targetPlayers: present.length },
      players: players.filter((player) => present.includes(player.id)),
    });
    expect(planAfter.teams.reduce((acc, team) => acc + team.players.length, 0)).toBe(16);
  });

  it('一键全到 / 全不到只影响签到，不影响已有执行记录', () => {
    const { session, ids, plan } = setup(18);
    const started = startRound(session, plan, NOW);
    const allAbsent = setAllAttendance(started, ids, false);
    expect(presentIds(allAbsent, ids)).toHaveLength(0);
    expect(allAbsent.rounds).toHaveLength(1);
  });
});

describe('逐局执行', () => {
  it('开始一局后状态变为执行中，重复开始不会叠加记录', () => {
    const { session, plan } = setup(18);
    const first = startRound(session, plan, NOW);
    expect(first.status).toBe('running');
    expect(openRound(first)).not.toBeNull();

    const second = startRound(first, plan, NOW);
    expect(second.rounds).toHaveLength(1);
  });

  it('结束一局后可以开始下一局，局次按方案顺序推进', () => {
    const { session, plan } = setup(18);
    let next = startRound(session, plan, NOW);
    expect(nextRoundIndex(next, plan)).toBe(1);
    next = finishRound(next, NOW);
    expect(openRound(next)).toBeNull();
    expect(executedRounds(next)).toHaveLength(1);
  });

  it('跳过的局计入记录但不计为已打局次', () => {
    const { session, plan } = setup(18);
    let next = startRound(session, plan, NOW);
    next = finishRound(next, NOW);
    next = skipRound(next, plan, NOW);
    expect(next.rounds).toHaveLength(2);
    expect(executedRounds(next)).toHaveLength(1);
    const summary = summarize(next, plan);
    expect(summary.skippedRounds).toBe(1);
    expect(summary.executedRounds).toBe(1);
  });

  it('结束整场会把仍开着的一局补上结束时间', () => {
    const { session, plan } = setup(18);
    const started = startRound(session, plan, NOW);
    const finished = finishSession(started, NOW);
    expect(finished.status).toBe('finished');
    expect(finished.rounds[0]?.endedAt).not.toBeNull();
    expect(finished.finishedAt).not.toBeNull();
  });
});

describe('复盘', () => {
  it('18 人 4 队打满 3 局：每人 3 局、6 场对局、公平差为 0、利用率 100%', () => {
    const { plan, session } = setup(18);
    const done = runRounds(session, plan, plan.rotation.length);
    const summary = summarize(done, plan);

    expect(summary.executedRounds).toBe(3);
    expect(summary.matches).toBe(6);
    expect(summary.fairnessSpread).toBe(0);
    expect(summary.utilization).toBeCloseTo(1, 5);
    expect(summary.tallies.every((tally) => tally.played === 3)).toBe(true);
    expect(summary.suggestions.some((text) => text.includes('轮换公平'))).toBe(true);
  });

  it('3 队单场地轮换：每人打 2 局休 1 局，等待时间等于一局时长', () => {
    const plan = threeTeamPlan();
    const ids = plan.teams.flatMap((team) => team.players.map((player) => player.id));
    const session = runRounds(createSession('g-3', plan, ids), plan, 3);
    const summary = summarize(session, plan);

    expect(summary.executedRounds).toBe(3);
    expect(summary.tallies.every((tally) => tally.played === 2)).toBe(true);
    expect(summary.tallies.every((tally) => tally.rested === 1)).toBe(true);
    expect(summary.tallies.every((tally) => tally.waitedMinutes === 20)).toBe(true);
    expect(summary.fairnessSpread).toBe(0);
  });

  it('有人缺场时，复盘点出缺场人数，并且只统计到场球友', () => {
    const { plan, session, ids } = setup(18);
    let next = toggleAttendance(session, ids[0]!);
    next = toggleAttendance(next, ids[1]!);
    const done = runRounds(next, plan, 1);
    const summary = summarize(done, plan);

    expect(summary.registered).toBe(18);
    expect(summary.present).toBe(16);
    expect(summary.noShows).toHaveLength(2);
    expect(summary.suggestions.some((text) => text.includes('未到场'))).toBe(true);
    expect(summary.suggestions.some((text) => text.includes('完成 1/3 局'))).toBe(true);
  });

  it('方案在执行中途变化时，复盘会提示以当前方案为准', () => {
    const { plan, session, draft } = setup(18);
    const done = runRounds(session, plan, 1);
    const changed = buildPlan({ draft: { ...draft, targetPlayers: 16 }, players: [] });
    const summary = summarize(done, changed);
    expect(summary.planChanged).toBe(true);
    expect(summary.suggestions.some((text) => text.includes('方案被修改'))).toBe(true);
  });
});
