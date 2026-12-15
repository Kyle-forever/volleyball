import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SPORT_ORDER } from '../domain/sportTheme';
import { SportLanding } from './SportLanding';

describe('运动母页面', () => {
  it('展示大标题和六个按固定顺序排列的运动入口', () => {
    const html = renderToString(<SportLanding onPick={() => {}} />);
    expect(html).toContain('附近有球局');
    expect(html.match(/class="sport-card"/g)).toHaveLength(6);
    const positions = SPORT_ORDER.map((sport) => html.indexOf(`data-sport="${sport}"`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(html).toContain('--sport-color:#f2c14e');
  });

  it('每个运动入口都带名称和进入提示', () => {
    const html = renderToString(<SportLanding onPick={() => {}} />);
    expect(html.match(/进入球局/g)).toHaveLength(6);
    for (const label of ['排球', '足球', '篮球', '乒乓球', '网球', '羽毛球']) {
      expect(html).toContain(`>${label}<`);
    }
  });
});
