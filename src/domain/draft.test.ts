import { describe, expect, it } from 'vitest';
import { createDefaultDraft, normalizeDraft, sportDefaults, validateDraft } from '../domain/draft';
import { parseIntentLocal } from '../domain/intent';
import { maxPlayers } from '../domain/sports';

const NOW = new Date('2026-12-07T10:00:00');

describe('球局人数上限', () => {
  it('最大人数 = 场地数 × 项目单场容量', () => {
    expect(maxPlayers('volleyball', 1)).toBe(14);
    expect(maxPlayers('volleyball', 2)).toBe(28);
    expect(maxPlayers('volleyball', 3)).toBe(42);
    expect(maxPlayers('basketball', 1)).toBe(20);
    expect(maxPlayers('basketball', 2)).toBe(40);
    expect(maxPlayers('football', 1)).toBe(32);
    expect(maxPlayers('football', 3)).toBe(96);
    for (const sport of ['tableTennis', 'tennis', 'badminton'] as const) {
      expect(maxPlayers(sport, 1)).toBe(6);
      expect(maxPlayers(sport, 2)).toBe(12);
    }
  });

  it('normalizeDraft 会按场地数把超出上限的人数收紧', () => {
    const volleyball = normalizeDraft({ ...createDefaultDraft(NOW), targetPlayers: 36 });
    expect(volleyball.targetPlayers).toBe(28);

    const volleyballThree = normalizeDraft({
      ...createDefaultDraft(NOW),
      courtIds: ['west', 'middle', 'east'],
      targetPlayers: 50,
    });
    expect(volleyballThree.targetPlayers).toBe(42);

    const football = normalizeDraft({
      ...createDefaultDraft(NOW),
      ...sportDefaults('football'),
      targetPlayers: 40,
    });
    expect(football.targetPlayers).toBe(32);

    const basketball = normalizeDraft({
      ...createDefaultDraft(NOW),
      ...sportDefaults('basketball'),
      courtIds: ['west', 'middle'],
      targetPlayers: 50,
    });
    expect(basketball.targetPlayers).toBe(40);

    const tennis = normalizeDraft({
      ...createDefaultDraft(NOW),
      ...sportDefaults('tennis'),
      racketFormat: 'doubles',
      targetPlayers: 9,
    });
    expect(tennis.targetPlayers).toBe(6);
  });

  it('validateDraft 拒绝超过当前场地容量的人数', () => {
    const issues = validateDraft({ ...createDefaultDraft(NOW), targetPlayers: 29 }, NOW);
    expect(issues.some((issue) => issue.field === 'targetPlayers')).toBe(true);
    expect(issues.find((issue) => issue.field === 'targetPlayers')?.message).toContain('28');

    const ok = validateDraft({ ...createDefaultDraft(NOW), targetPlayers: 28 }, NOW);
    expect(ok.some((issue) => issue.field === 'targetPlayers')).toBe(false);
  });

  it('本地解析会按场地数把超出上限的人数收紧', () => {
    const volleyball = parseIntentLocal('周五晚上约 30 个人打排球', NOW, 'volleyball', 2);
    expect(volleyball.patch.targetPlayers).toBe(28);
    expect(volleyball.uncertainty.some((item) => item.includes('28'))).toBe(true);

    const withCourts = parseIntentLocal('约 30 个人打排球，开两场', NOW);
    expect(withCourts.patch.targetPlayers).toBe(28);

    const basketball = parseIntentLocal('约 45 个人打篮球，开两场', NOW);
    expect(basketball.patch.targetPlayers).toBe(40);

    const badminton = parseIntentLocal('约 8 个人打羽毛球', NOW, 'badminton');
    expect(badminton.patch.targetPlayers).toBe(6);
  });

  it('篮球和足球支持半场 / 全场，半场单场容量减半', () => {
    expect(maxPlayers('basketball', 1, 'half')).toBe(10);
    expect(maxPlayers('basketball', 2, 'half')).toBe(20);
    expect(maxPlayers('football', 1, 'half')).toBe(16);
    expect(maxPlayers('football', 2, 'half')).toBe(32);
    expect(maxPlayers('volleyball', 1, 'half')).toBe(14);

    const halfBasketball = normalizeDraft({
      ...createDefaultDraft(NOW),
      ...sportDefaults('basketball'),
      courtType: 'half',
      targetPlayers: 18,
    });
    expect(halfBasketball.courtType).toBe('half');
    expect(halfBasketball.targetPlayers).toBe(10);

    const halfFootball = normalizeDraft({
      ...createDefaultDraft(NOW),
      ...sportDefaults('football'),
      courtIds: ['west', 'middle'],
      courtType: 'half',
      targetPlayers: 40,
    });
    expect(halfFootball.targetPlayers).toBe(32);

    const fullFootball = normalizeDraft({
      ...createDefaultDraft(NOW),
      ...sportDefaults('football'),
      courtIds: ['west', 'middle'],
      courtType: 'full',
      targetPlayers: 40,
    });
    expect(fullFootball.targetPlayers).toBe(40);

    const ignored = normalizeDraft({
      ...createDefaultDraft(NOW),
      courtType: 'half',
      targetPlayers: 30,
    });
    expect(ignored.courtType).toBeUndefined();
    expect(ignored.targetPlayers).toBe(28);

    const invalid = validateDraft(
      {
        ...createDefaultDraft(NOW),
        ...sportDefaults('basketball'),
        courtType: 'half',
        targetPlayers: 11,
      },
      NOW,
    );
    expect(invalid.some((issue) => issue.field === 'targetPlayers')).toBe(true);
    expect(invalid.find((issue) => issue.field === 'targetPlayers')?.message).toContain('10');
  });

  it('本地解析识别篮球 / 足球的半场与全场', () => {
    const halfBasketball = parseIntentLocal('约 20 个人打篮球半场', NOW, 'basketball', 1);
    expect(halfBasketball.patch.courtType).toBe('half');
    expect(halfBasketball.patch.targetPlayers).toBe(10);

    const halfFootball = parseIntentLocal('约 40 个人踢足球半场，开两场', NOW, 'football', 2);
    expect(halfFootball.patch.courtType).toBe('half');
    expect(halfFootball.patch.targetPlayers).toBe(32);

    const fullFootball = parseIntentLocal('约 40 个人踢足球全场，开两场', NOW, 'football', 2);
    expect(fullFootball.patch.courtType).toBe('full');
    expect(fullFootball.patch.targetPlayers).toBe(40);

    const keepHalf = parseIntentLocal('约 20 个人打篮球', NOW, 'basketball', 1, 'half');
    expect(keepHalf.patch.courtType).toBeUndefined();
    expect(keepHalf.patch.targetPlayers).toBe(10);
  });
});
