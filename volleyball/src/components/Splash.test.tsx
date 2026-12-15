import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Splash } from './Splash';

describe('开场动画', () => {
  it('只渲染六色运动环按钮，不出现任何可见文案', () => {
    const html = renderToString(<Splash onFinish={() => {}} />);
    expect(html.match(/class="splash__seg"/g)).toHaveLength(6);
    expect(html).toContain('aria-label="进入野球局"');
    expect(html.replace(/<[^>]*>/g, '').trim()).toBe('');
  });
});
