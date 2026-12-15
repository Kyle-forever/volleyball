import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SPORT_COLORS, SPORT_ORDER } from '../domain/sportTheme';
import { SportLanding } from './SportLanding';

describe('运动母页面', () => {
  it('展示大标题和六个按固定顺序排列的运动入口', () => {
    const html = renderToString(<SportLanding onPick={() => {}} />);
    expect(html).toContain('附近有球局');
    expect(html.match(/class="sport-card"/g)).toHaveLength(6);
    const positions = SPORT_ORDER.map((sport) => html.indexOf(`data-sport="${sport}"`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    for (const color of Object.values(SPORT_COLORS)) {
      expect(html).toContain(`--sport-color:${color}`);
    }
  });

  it('每个运动入口都带名称、箭头和对应的运动 logo', () => {
    const html = renderToString(<SportLanding onPick={() => {}} />);
    expect(html.match(/class="sport-card__logo"/g)).toHaveLength(6);
    expect(html.match(/class="sport-card__arrow"/g)).toHaveLength(6);
    for (const label of ['排球', '足球', '篮球', '乒乓球', '网球', '羽毛球']) {
      expect(html).toContain(`>${label}<`);
    }
    for (const art of ['volleyball', 'football', 'basketball', 'table-tennis', 'tennis', 'badminton']) {
      expect(html).toContain(`images/sports/${art}.png?v=2`);
    }
    expect(html).not.toContain('sport-card__go');
    expect(html).not.toContain('sport-card__tagline');
  });
});
