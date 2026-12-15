import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import App from '../App';

describe('首屏渲染', () => {
  it('包含天气决策、组局方案和发布入口', () => {
    const html = renderToString(<App />);
    expect(html).toContain('球局时段');
    expect(html).toContain('AI 组局方案');
    expect(html).toContain('轮换安排');
    expect(html).toContain('确认并发布球局');
    expect(html).toContain('AI 解析需求');
    expect(html).toContain('练完了？复盘一个动作');
    expect(html).toContain('本地看看关键姿势提示');
  });
});
