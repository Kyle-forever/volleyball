import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PlannerEntry } from './PlannerEntry';

describe('运动页首屏 AI 组局入口', () => {
  it('展示当前运动的组局入口和免登录体验入口', () => {
    const html = renderToString(<PlannerEntry sport="basketball" onDemo={() => {}} onOpen={() => {}} />);
    expect(html).toContain('AI 组局参谋');
    expect(html.replace(/<!--.*?-->/g, '')).toContain('一句话，把篮球这局组明白');
    expect(html).toContain('免登录体验完整组局');
    expect(html).toContain('进入 AI 组局参谋');
    expect(html).toContain('演示只生成草稿，不会发布球局');
  });
});
