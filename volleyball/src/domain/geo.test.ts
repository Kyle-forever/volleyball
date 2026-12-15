import { describe, expect, it } from 'vitest';
import { courtCoords, distanceToCourt, formatDistance, haversineMeters, nearestCourt } from './geo';

describe('GPS 距离计算', () => {
  it('纬度相差 1 度约 111 公里', () => {
    const distance = haversineMeters({ lat: 40, lng: 116 }, { lat: 41, lng: 116 });
    expect(distance).toBeGreaterThan(110_000);
    expect(distance).toBeLessThan(112_000);
  });

  it('距离格式化', () => {
    expect(formatDistance(120)).toBe('120 m');
    expect(formatDistance(1530)).toBe('1.5 km');
    expect(formatDistance(Number.NaN)).toBe('--');
  });

  it('最近球场按距离选出', () => {
    expect(nearestCourt({ lat: courtCoords('west').lat, lng: courtCoords('west').lng })).toBe('west');
    expect(nearestCourt({ lat: courtCoords('east').lat, lng: courtCoords('east').lng })).toBe('east');
  });

  it('球场自身距离为零且坐标有效', () => {
    expect(courtCoords('middle').lng).toBeCloseTo(116.29, 2);
    expect(distanceToCourt('west', courtCoords('west'))).toBeCloseTo(0, 5);
  });
});
