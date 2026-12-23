import { describe, expect, it } from 'vitest';
import { forecastUrl } from './weather';

describe('天气坐标', () => {
  it('按传入的定位坐标构造天气请求', () => {
    const url = new URL(forecastUrl(31.23, 121.47));
    expect(url.searchParams.get('latitude')).toBe('31.23');
    expect(url.searchParams.get('longitude')).toBe('121.47');
    expect(url.searchParams.get('timezone')).toBe('Asia/Shanghai');
  });
});
