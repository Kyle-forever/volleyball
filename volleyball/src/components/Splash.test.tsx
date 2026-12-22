import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Splash } from './Splash';

describe('开屏上滑入场', () => {
  it('只渲染静态六色运动环按钮，不含涟漪和闪光节点', () => {
    const html = renderToString(<Splash onFinish={() => {}} />);
    expect(html.match(/class="splash__seg"/g)).toHaveLength(6);
    expect(html).toContain('aria-label="进入野球局"');
    expect(html).not.toContain('splash__ripple');
    expect(html).not.toContain('splash__flash');
    expect(html).not.toContain('is-burst');
    expect(html.replace(/<[^>]*>/g, '').trim()).toBe('');
  });
});
