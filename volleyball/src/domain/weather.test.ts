import { describe, expect, it } from 'vitest';
import { assessWeather, findAlternativeWindows, sliceWindow, type HourlySeries } from '../domain/weather';

function localISO(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function buildSeries(start: Date, hours: number, gustAt: (index: number) => number): HourlySeries {
  const time: string[] = [];
  const wind: number[] = [];
  const gust: number[] = [];
  const precip: number[] = [];
  for (let index = 0; index < hours; index += 1) {
    const date = new Date(start.getTime() + index * 3_600_000);
    time.push(localISO(date));
    wind.push(10);
    gust.push(gustAt(index));
    precip.push(5);
  }
  return { time, wind, gust, precip };
}

describe('天气时段决策', () => {
  it('按球局时间取窗，而不是取“当前 + 2 小时”', () => {
    const start = new Date('2026-12-08T18:00:00');
    const series = buildSeries(start, 8, () => 12);
    const window = sliceWindow(series, localISO(new Date('2026-12-08T19:30:00')), 120);
    expect(window).not.toBeNull();
    expect(window?.samples.length).toBe(3);
    expect(window?.samples[0]?.time.endsWith('19:00')).toBe(true);
    expect(window?.maxGust).toBe(12);
  });

  it('阵风 45 km/h 建议改期', () => {
    const start = new Date('2026-12-08T18:00:00');
    const series = buildSeries(start, 8, () => 45);
    const assessment = assessWeather(sliceWindow(series, localISO(new Date('2026-12-08T19:00:00')), 120));
    expect(assessment.verdict).toBe('reschedule');
    expect(assessment.reasons.join('')).toContain('阵风');
  });

  it('阵风 32 km/h 提示谨慎确认', () => {
    const start = new Date('2026-12-08T18:00:00');
    const series = buildSeries(start, 8, () => 32);
    const assessment = assessWeather(sliceWindow(series, localISO(new Date('2026-12-08T19:00:00')), 120));
    expect(assessment.verdict).toBe('caution');
  });

  it('风况平稳时给出“适合开局”', () => {
    const start = new Date('2026-12-08T18:00:00');
    const series = buildSeries(start, 8, () => 10);
    const assessment = assessWeather(sliceWindow(series, localISO(new Date('2026-12-08T19:00:00')), 120));
    expect(assessment.verdict).toBe('good');
    expect(assessment.score).toBeGreaterThan(80);
  });

  it('给出的改期候选不超过 2 个且都可用', () => {
    const start = new Date(Date.now() + 24 * 3_600_000);
    start.setMinutes(0, 0, 0);
    const series = buildSeries(start, 72, () => 10);
    const alternatives = findAlternativeWindows(series, localISO(start), 120);
    expect(alternatives.length).toBeGreaterThan(0);
    expect(alternatives.length).toBeLessThanOrEqual(2);
    for (const alternative of alternatives) {
      expect(alternative.assessment.verdict).not.toBe('reschedule');
    }
  });
});
