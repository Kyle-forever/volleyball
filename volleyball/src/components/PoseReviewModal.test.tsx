import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PoseReviewModal } from './PoseReviewModal';

describe('云端动作复盘弹窗', () => {
  it('渲染云端视频选择入口和隐私说明', () => {
    const html = renderToString(<PoseReviewModal onClose={() => {}} />);
    expect(html).toContain('排球垫球动作分析');
    expect(html).toContain('选择 5–15 秒的垫球视频');
    expect(html).toContain('不发送原视频');
    expect(html).toContain('开始分析');
    expect(html).toContain('同意发送 12 张截图至 DeepSeek');
  });
});
