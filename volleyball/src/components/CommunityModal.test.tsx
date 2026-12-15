import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../data/games';
import { CommunityModal, FriendsModal } from './CommunityModal';

const user: SessionUser = { id: 'u1', username: 'yaskarui', name: '亚斯卡鲁伊' };

describe('球友社区与球友弹窗', () => {
  it('社区弹窗只展示论坛入口', () => {
    const html = renderToString(<CommunityModal user={user} onClose={() => undefined} />);
    expect(html).toContain('球友社区');
    expect(html).toContain('论坛');
    expect(html).toContain('发布帖子');
    expect(html).toContain('评论消息');
    expect(html).toContain('全部帖子');
    expect(html).toContain('我的帖子');
    expect(html).toContain('搜索帖子');
    expect(html).not.toContain('私信');
    expect(html).not.toContain('搜索球友');
  });

  it('球友弹窗展示球友和私信入口', () => {
    const html = renderToString(<FriendsModal user={user} onClose={() => undefined} />);
    expect(html).toContain('球友与私信');
    expect(html).toContain('球友');
    expect(html).toContain('私信');
    expect(html).toContain('搜索球友');
    expect(html).not.toContain('发布帖子');
  });
});
