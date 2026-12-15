import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Header } from './Header';

describe('顶部导航提醒', () => {
  it('展示好友申请和评论消息数量', () => {
    const html = renderToString(
      <Header
        user={{ id: 'u1', username: 'yaskarui', name: '亚斯卡鲁伊' }}
        mode="demo"
        onAuth={() => undefined}
        onSignOut={() => undefined}
        friendRequests={2}
        commentNotifications={5}
      />,
    );
    expect(html).toContain('aria-label="2 条好友申请"');
    expect(html).toContain('aria-label="5 条评论消息"');
  });

  it('没有提醒时不显示数量徽标', () => {
    const html = renderToString(
      <Header user={null} mode="demo" onAuth={() => undefined} onSignOut={() => undefined} />,
    );
    expect(html).not.toContain('link-badge');
  });
});
