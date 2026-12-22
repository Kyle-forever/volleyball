import { describe, expect, it } from 'vitest';
import { parseIntentLocal } from '../domain/intent';

const NOW = new Date('2026-12-07T10:00:00');

describe('自然语言需求解析（本地兜底）', () => {
  it('解析“周五晚 18 人、新手多、开两场”', () => {
    const result = parseIntentLocal('周五晚上想约 18 个人打球，新手多一点，最好能同时开两场', NOW);
    expect(result.patch.targetPlayers).toBe(18);
    expect(result.patch.courtIds?.length).toBe(2);
    expect(result.patch.skillMix?.newbie ?? 0).toBeGreaterThan(result.patch.skillMix?.advanced ?? 0);
    expect(result.patch.startsAt).toBe('2026-12-11T19:30');
    expect(result.understood.length).toBeGreaterThanOrEqual(3);
  });

  it('解析“明天 8 点、10 个人”', () => {
    const result = parseIntentLocal('明天 8 点，10 个人，随便打打', NOW);
    expect(result.patch.targetPlayers).toBe(10);
    expect(result.patch.startsAt).toBe('2026-12-08T08:00');
  });

  it('识别晚上 7 点半', () => {
    const result = parseIntentLocal('今晚 7 点半打两局', NOW);
    expect(result.patch.startsAt).toBe('2026-12-07T19:30');
  });

  it('识别明晚的时间并保持 19:30', () => {
    const result = parseIntentLocal('明晚 7 点半，18 个人打排球', NOW);
    expect(result.patch.startsAt).toBe('2026-12-08T19:30');
  });

  it('支持自定义开场地球场数量', () => {
    const result = parseIntentLocal('周五晚 32 个人，开四块场地', NOW);
    expect(result.patch.targetPlayers).toBe(32);
    expect(result.patch.maxCourts).toBe(4);
    expect(result.patch.courtIds?.length).toBe(3);
  });

  it('信息不足时明确提示需要确认', () => {
    const result = parseIntentLocal('今晚想打球', NOW);
    expect(result.uncertainty.length).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThan(0.6);
  });
});
