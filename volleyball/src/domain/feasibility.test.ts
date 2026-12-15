import { describe, expect, it } from 'vitest';
import { estimateFeasibility } from './feasibility';
import { assessWeather, type WeatherWindow } from './weather';

const window: WeatherWindow = {
  startISO: '2026-12-19T19:00',
  endISO: '2026-12-19T21:00',
  samples: [],
  maxWind: 5,
  maxGust: 10,
  maxPrecip: 0,
};

describe('成局机会', () => {
  it('多个偏好也只占一个位置，且可按备选重新匹配', () => {
    const estimate = estimateFeasibility({
      sport: 'volleyball',
      target: 8,
      indoor: true,
      weather: assessWeather(null),
      registrations: [
        ['receiver', 'setter'],
        ['receiver', 'outside'],
        ['outside', 'middle'],
      ],
    });
    expect(estimate.positions?.covered).toBe(3);
    expect(estimate.positions?.required).toBe(5);
    expect(estimate.missing).toBe(5);
  });

  it('室外大风降低成局估计，室内忽略同一时段的室外天气', () => {
    const input = {
      sport: 'basketball' as const,
      target: 4,
      registrations: [[], [], [], []],
      indoor: false,
    };
    const calm = estimateFeasibility({ ...input, weather: assessWeather(window) });
    const windy = estimateFeasibility({ ...input, weather: assessWeather({ ...window, maxGust: 50 }) });
    const indoor = estimateFeasibility({
      ...input,
      indoor: true,
      weather: assessWeather({ ...window, maxGust: 50 }),
    });
    expect(windy.percent).toBeLessThan(calm.percent);
    expect(indoor.percent).toBe(calm.percent);
    expect(indoor.positions).toBeNull();
  });
});
