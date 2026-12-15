import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PoseReviewModal } from './PoseReviewModal';

describe('本地动作复盘弹窗', () => {
  it('渲染本地视频选择入口和隐私说明', () => {
    const html = renderToString(<PoseReviewModal onClose={() => {}} />);
    expect(html).toContain('排球垫球动作分析');
    expect(html).toContain('选择 5–15 秒的垫球视频');
    expect(html).toContain('不会上传或保存');
    expect(html).toContain('开始分析');
    expect(html).not.toContain('上传视频做姿势提示');
  });
});
