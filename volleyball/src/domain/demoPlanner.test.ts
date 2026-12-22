import { describe, expect, it } from 'vitest';
import { createPlannerDemo } from './demoPlanner';
import { validateDraft } from './draft';
import { SPORTS, type SportId } from './sports';

const NOW = new Date('2026-12-22T10:00:00');
const SPORT_IDS = Object.keys(SPORTS) as SportId[];

describe('免登录组局演示', () => {
  it('六项运动都能生成无需登录的完整有效草稿', () => {
    for (const sport of SPORT_IDS) {
      const demo = createPlannerDemo(sport, NOW);
      expect(demo.intent.source).toBe('local');
      expect(demo.intent.understood.length).toBeGreaterThan(0);
      expect(demo.intent.uncertainty.join('')).toContain('免登录演示');
      expect(demo.text).toContain(SPORTS[sport].label);
      expect(demo.draft.sport).toBe(sport);
      expect(validateDraft(demo.draft, NOW)).toEqual([]);
    }
  });

  it('排球演示包含新手居多和两块场地的解析结果', () => {
    const demo = createPlannerDemo('volleyball', NOW);
    expect(demo.draft.targetPlayers).toBe(18);
    expect(demo.draft.maxCourts).toBe(2);
    expect(demo.draft.courtIds).toHaveLength(2);
    expect(demo.draft.skillMix.newbie).toBeGreaterThan(demo.draft.skillMix.advanced);
    expect(demo.intent.understood.join('')).toContain('新手居多');
    expect(demo.draft.startsAt).toBe('2026-12-23T19:30');
  });

  it('拍类运动演示自动采用双打并按 4 人组局', () => {
    for (const sport of ['tableTennis', 'tennis', 'badminton'] as const) {
      const demo = createPlannerDemo(sport, NOW);
      expect(demo.draft.racketFormat).toBe('doubles');
      expect(demo.draft.targetPlayers).toBe(4);
      expect(demo.intent.understood.join('')).toContain('双打');
    }
  });
});
