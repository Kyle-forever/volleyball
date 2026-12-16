import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CommunityUser } from '../data/community';
import type { SessionUser } from '../data/games';
import { PublicProfileModal } from './PublicProfileModal';

const viewer: SessionUser = { id: 'u1', username: 'yaskarui', name: '亚斯卡鲁伊' };
const target: CommunityUser = {
  id: 'demo-lin',
  username: 'linyi',
  nickname: '林一',
  avatarUrl: null,
  skillLevel: 'casual',
};

describe('球友主页弹窗', () => {
  it('首屏展示球友身份与加载状态', () => {
    const html = renderToString(
      <PublicProfileModal viewer={viewer} target={target} onClose={() => undefined} onMessage={() => undefined} />,
    ).replaceAll('<!-- -->', '');
    expect(html).toContain('林一 的主页');
    expect(html).toContain('@linyi');
    expect(html).toContain('正在加载球友主页');
    expect(html).toContain('发私信');
  });

  it('没有私信入口时不显示发私信按钮', () => {
    const html = renderToString(
      <PublicProfileModal viewer={viewer} target={target} onClose={() => undefined} />,
    ).replaceAll('<!-- -->', '');
    expect(html).not.toContain('发私信');
  });
});
