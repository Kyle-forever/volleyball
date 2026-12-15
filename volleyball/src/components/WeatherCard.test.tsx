import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CurrentWeather } from '../data/weather';
import type { WeatherAssessment } from '../domain/weather';
import { WeatherCard } from './WeatherCard';

const current: CurrentWeather = {
  temperature: 18.4,
  apparent: 17.8,
  weatherCode: 0,
  wind: 10,
  gust: 18,
  direction: 120,
  updatedAt: '2026-12-15T18:10:00+08:00',
};

const assessment: WeatherAssessment = {
  verdict: 'good',
  headline: '适合开局',
  reasons: ['风速适中'],
  factors: [],
  score: 90,
  window: {
    startISO: '2026-12-15T18:00:00+08:00',
    endISO: '2026-12-15T20:00:00+08:00',
    samples: [],
    maxWind: 12,
    maxGust: 20,
    maxPrecip: 10,
  },
};

describe('WeatherCard', () => {
  it('用紧凑的详情条展示天气摘要和展开内容', () => {
    const html = renderToString(
      <WeatherCard
        current={current}
        assessment={assessment}
        loading={false}
        error=""
        alternatives={[]}
        onRefresh={() => {}}
        onPickTime={() => {}}
      />,
    );

    expect(html).toContain('<details');
    expect(html).toContain('球局时段 · 室外天气');
    expect(html).toContain('适合开局');
    expect(html).toContain('风速');
    expect(html).toContain('风况详情');
    expect(html).toContain('体感');
    expect(html).toContain('重新获取天气与风况');
  });
});
