import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../data/games';
import { CommunityModal } from './CommunityModal';

const user: SessionUser = { id: 'u1', username: 'yaskarui', name: '亚斯卡鲁伊' };

describe('球友社区', () => {
  it('展示论坛、球友和私信入口', () => {
    const html = renderToString(<CommunityModal user={user} onClose={() => undefined} />);
    expect(html).toContain('球友社区');
    expect(html).toContain('论坛');
    expect(html).toContain('球友');
    expect(html).toContain('私信');
    expect(html).toContain('发布帖子');
  });
});
