import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import App from '../App';

describe('首屏渲染', () => {
  it('首屏直接展示六项运动的母页面入口', () => {
    const html = renderToString(<App />);
    expect(html).not.toContain('进入野球局');
    expect(html).toContain('附近有球局');
    for (const label of ['球友', '社区', '我的']) {
      expect(html).toContain(`>${label}<`);
    }
    expect(html.match(/class="sport-card"/g)).toHaveLength(6);
    for (const label of ['排球', '足球', '篮球', '乒乓球', '网球', '羽毛球']) {
      expect(html).toContain(`>${label}<`);
    }
    expect(html).not.toContain('北京邮电大学');
    expect(html).not.toContain('沙河校区');
  });
});
