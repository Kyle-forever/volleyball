import { describe, expect, it } from 'vitest';
import { diffPlans } from '../domain/diff';
import { createDefaultDraft } from '../domain/draft';
import { buildPlan, mergePlayers, synthesizePlayers } from '../domain/plan';
import type { Draft, PlayerInput } from '../domain/types';

function makeDraft(overrides: Partial<Draft> = {}): Draft {
  return { ...createDefaultDraft(new Date('2026-12-07T10:00:00')), ...overrides };
}

function makePlayers(count: number, setterCount = 2): PlayerInput[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    name: `P${index}`,
    positions: [index < setterCount ? 'setter' : 'outside'],
    skill: ((index % 3) + 2) as 2 | 3 | 4,
    source: 'registration' as const,
  }));
}

describe('组局方案求解', () => {
  it('18 人默认草稿分成 4 队、2 块场地，且每人只出现一次', () => {
    const draft = makeDraft({ targetPlayers: 18 });
    const players = synthesizePlayers(draft);
    const plan = buildPlan({ draft, players });

    expect(plan.format.teams).toBe(4);
    expect(plan.format.courts).toBe(2);
    expect(plan.teams.map((team) => team.players.length).sort()).toEqual([4, 4, 5, 5]);

    const ids = plan.teams.flatMap((team) => team.players.map((player) => player.id));
    expect(new Set(ids).size).toBe(18);
  });

  it('12 人时优先 2 队 × 6 人、1 块场地', () => {
    const draft = makeDraft({ targetPlayers: 12 });
    const plan = buildPlan({ draft, players: synthesizePlayers(draft) });
    expect(plan.format.teams).toBe(2);
    expect(plan.format.teamSize).toBe(6);
    expect(plan.format.courts).toBe(1);
  });

  it('二传足够时每队至少 1 名二传', () => {
    const draft = makeDraft({ targetPlayers: 12 });
    const plan = buildPlan({ draft, players: makePlayers(12, 2) });
    for (const team of plan.teams) {
      expect(team.roleCounts.setter).toBeGreaterThanOrEqual(1);
    }
  });

  it('相同输入生成相同方案（可复现）', () => {
    const draft = makeDraft({ targetPlayers: 18 });
    const players = synthesizePlayers(draft);
    const first = buildPlan({ draft, players });
    const second = buildPlan({ draft, players });
    expect(first.signature).toBe(second.signature);
  });

  it('轮换局数与场地数匹配：4 队 2 场时每局 2 场对局', () => {
    const draft = makeDraft({ targetPlayers: 24 });
    const plan = buildPlan({ draft, players: synthesizePlayers(draft) });
    expect(plan.rotation.length).toBe(Math.max(2, plan.format.teams - 1));
    for (const round of plan.rotation) {
      expect(round.matches.length).toBeLessThanOrEqual(plan.format.courts);
      expect(round.matches.length).toBeGreaterThan(0);
    }
  });

  it.each([
    ['football', 10, 'singles', 5],
    ['basketball', 10, 'singles', 5],
    ['tableTennis', 2, 'singles', 1],
    ['tennis', 4, 'doubles', 2],
    ['badminton', 8, 'doubles', 2],
  ] as const)('按 %s 的人数与打法分队，并遵守单场地容量', (sport, targetPlayers, racketFormat, size) => {
    const draft = makeDraft({ sport, targetPlayers, racketFormat, courtIds: ['west'], maxCourts: 1 });
    const plan = buildPlan({ draft, players: synthesizePlayers(draft) });
    expect(plan.teams.every((team) => team.players.length === size)).toBe(true);
    expect(plan.rotation.every((round) => round.matches.length === 1 && round.matches[0]?.courtId === 'west')).toBe(
      true,
    );
    expect(
      new Set(plan.rotation.flatMap((round) => round.matches.flatMap((match) => [match.home, match.away]))).size,
    ).toBe(plan.teams.length);
    expect(new Date(plan.rotation.at(-1)!.endISO).getTime() - new Date(draft.startsAt).getTime()).toBeLessThanOrEqual(
      draft.durationMin * 60_000,
    );
  });

  it('自定义最多场地数量超过命名场地时使用虚拟槽位', () => {
    const draft = makeDraft({ targetPlayers: 32, maxCourts: 4 });
    const plan = buildPlan({ draft, players: synthesizePlayers(draft) });
    expect(plan.format.courts).toBe(4);
    expect(plan.rotation.some((round) => round.matches.some((match) => match.courtId.startsWith('slot-')))).toBe(true);
  });

  it('真实报名优先于预估球员，人数不足时补齐', () => {
    const draft = makeDraft({ targetPlayers: 12 });
    const registered = makePlayers(5, 1);
    const merged = mergePlayers(draft, registered);
    expect(merged.length).toBe(12);
    expect(merged.slice(0, 5).every((player) => player.source === 'registration')).toBe(true);
  });

  it('人数变化会产出可读的方案 diff', () => {
    const draft = makeDraft({ targetPlayers: 18 });
    const before = buildPlan({ draft, players: synthesizePlayers(draft) });
    const afterDraft = { ...draft, targetPlayers: 12 };
    const after = buildPlan({ draft: afterDraft, players: synthesizePlayers(afterDraft) });
    const changes = diffPlans(before, after);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.some((change) => change.message.includes('赛制'))).toBe(true);
  });
});
