import { describe, expect, it } from 'vitest';
import { buildUserInsights, recommendGameForUser, type InsightGame, type InsightProfile } from './userInsights';

const profile: InsightProfile = {
  preferredPositions: ['setter'],
  skillLevel: 'advanced',
  availabilitySlots: ['1-evening'],
};

function makeGame(overrides: Partial<InsightGame> & Pick<InsightGame, 'id'>): InsightGame {
  return {
    title: '测试球局',
    sport: 'volleyball',
    startsAt: '2026-12-22T19:30',
    status: 'open',
    maxPlayers: 6,
    hostId: 'host',
    registrations: [],
    ...overrides,
  };
}

describe('用户画像整理', () => {
  it('从个人资料和报名记录汇总运动、位置、时段、频率、球友和水平', () => {
    const games: InsightGame[] = [
      makeGame({
        id: 'past-1',
        startsAt: '2026-12-18T19:00',
        status: 'finished',
        registrations: [
          { playerId: 'u1', name: '我', positions: ['setter'], skillLevel: 'advanced' },
          { playerId: 'u2', name: '小林', positions: ['outside'] },
        ],
      }),
      makeGame({
        id: 'past-2',
        startsAt: '2026-12-11T19:00',
        status: 'finished',
        registrations: [
          { playerId: 'u1', name: '我', positions: ['setter'], skillLevel: 'advanced' },
          { playerId: 'u2', name: '小林', positions: ['outside'] },
          { playerId: 'u3', name: '小王', positions: ['middle'] },
        ],
      }),
      makeGame({
        id: 'upcoming',
        startsAt: '2026-12-25T19:00',
        registrations: [{ playerId: 'u1', name: '我', positions: ['setter'] }],
      }),
      makeGame({
        id: 'basketball',
        sport: 'basketball',
        startsAt: '2026-12-19T10:00',
        status: 'finished',
        registrations: [
          { playerId: 'u1', name: '我', positions: [] },
          { playerId: 'u4', name: '篮球友' },
        ],
      }),
    ];

    const insights = buildUserInsights({
      profile,
      games,
      userId: 'u1',
      now: new Date('2026-12-22T08:00'),
    });

    expect(insights.commonSports[0]).toEqual({ sport: 'volleyball', label: '排球', count: 3 });
    expect(insights.commonSports[1].sport).toBe('basketball');
    expect(insights.positions[0]).toMatchObject({
      position: 'setter',
      label: '二传',
      count: 3,
      source: 'profile',
    });
    expect(insights.availability).toEqual(['1-evening']);
    expect(insights.availabilitySource).toBe('declared');
    expect(insights.availabilityLabel).toBe('周二晚上');
    expect(insights.participation).toMatchObject({
      total: 4,
      past: 3,
      upcoming: 1,
      last30Days: 3,
      frequencyLabel: '保持活跃',
    });
    expect(insights.coPlayers[0]).toMatchObject({ userId: 'u2', name: '小林', count: 2 });
    expect(insights.skillLabel).toBe('熟手');
  });

  it('没有设置空闲时段时根据历史参与推断常用时段', () => {
    const insights = buildUserInsights({
      profile: { ...profile, availabilitySlots: [] },
      games: [
        makeGame({
          id: 'past',
          startsAt: '2026-12-18T19:00',
          status: 'finished',
          registrations: [{ playerId: 'u1', name: '我' }],
        }),
      ],
      userId: 'u1',
      now: new Date('2026-12-22T08:00'),
    });

    expect(insights.inferredAvailability).toEqual(['4-evening']);
    expect(insights.availabilitySource).toBe('inferred');
    expect(insights.availabilityLabel).toContain('根据历史参与推断');
  });
});

describe('首页球局推荐', () => {
  const matchingGame = makeGame({
    id: 'matching',
    title: '缺个二传，来不？',
    venue: '西侧球场',
    registrations: [
      { playerId: 'host', name: '房主', position: 'receiver' },
      { playerId: 'p2', name: '主攻', position: 'outside' },
      { playerId: 'p3', name: '副攻', position: 'middle' },
      { playerId: 'p4', name: '接应', position: 'opposite' },
    ],
  });

  it('优先推荐位置、空闲时间和球友都匹配的球局', () => {
    const recommendation = recommendGameForUser({
      profile,
      games: [matchingGame],
      userId: 'u1',
      now: new Date('2026-12-22T08:00'),
    });

    expect(recommendation).toMatchObject({
      gameId: 'matching',
      sport: 'volleyball',
      headline: '今天有一场适合你的排球局。',
      reason: '你擅长二传，该球局刚好缺少二传，且时间与你的空闲安排匹配。',
      position: 'setter',
      timeMatch: 'declared',
      score: 80,
    });
    expect(recommendation?.reasons).toContain('位置契合：二传');
    expect(recommendation?.reasons).toContain('空闲时间匹配');
  });

  it('暂不感兴趣的球局不会再次推荐，已报名球局也不会推荐', () => {
    expect(
      recommendGameForUser({
        profile,
        games: [matchingGame],
        userId: 'u1',
        dismissedIds: ['matching'],
        now: new Date('2026-12-22T08:00'),
      }),
    ).toBeNull();

    const joined = {
      ...matchingGame,
      registrations: [...matchingGame.registrations, { playerId: 'u1', name: '我', position: 'setter' as const }],
    };
    expect(
      recommendGameForUser({
        profile,
        games: [joined],
        userId: 'u1',
        now: new Date('2026-12-22T08:00'),
      }),
    ).toBeNull();
  });

  it('没有空闲设置时用历史时段作为弱参考，并提示常一起打球的球友', () => {
    const history = makeGame({
      id: 'history-1',
      startsAt: '2026-12-15T19:00',
      status: 'finished',
      registrations: [
        { playerId: 'u1', name: '我', positions: ['setter'] },
        { playerId: 'c1', name: '小林', positions: ['outside'] },
      ],
    });
    const history2 = makeGame({
      id: 'history-2',
      startsAt: '2026-12-08T19:00',
      status: 'finished',
      registrations: [
        { playerId: 'u1', name: '我', positions: ['setter'] },
        { playerId: 'c1', name: '小林', positions: ['outside'] },
      ],
    });
    const nextWeek = makeGame({
      id: 'next-week',
      startsAt: '2026-12-29T19:30',
      registrations: [
        { playerId: 'c1', name: '小林', positions: ['outside'] },
        { playerId: 'p2', name: '主攻', positions: ['outside'] },
        { playerId: 'p3', name: '副攻', positions: ['middle'] },
        { playerId: 'p4', name: '接应', positions: ['opposite'] },
      ],
    });
    const recommendation = recommendGameForUser({
      profile: { ...profile, preferredPositions: [], availabilitySlots: [] },
      games: [history, history2, nextWeek],
      userId: 'u1',
      now: new Date('2026-12-22T20:00'),
    });

    expect(recommendation?.timeMatch).toBe('history');
    expect(recommendation?.reason).toContain('时间与你常用的打球时段一致');
    expect(recommendation?.reason).toContain('小林');
    expect(recommendation?.coPlayers).toEqual(['小林']);
  });

  it('没有任何契合信号时不硬推荐', () => {
    expect(
      recommendGameForUser({
        profile: { ...profile, preferredPositions: ['middle'], availabilitySlots: [] },
        games: [matchingGame],
        userId: 'u1',
        now: new Date('2026-12-22T08:00'),
      }),
    ).toBeNull();
  });
});
