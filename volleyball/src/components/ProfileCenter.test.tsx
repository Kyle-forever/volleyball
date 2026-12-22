import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Game, SessionUser } from '../data/games';
import { ProfileCenter } from './ProfileCenter';

const user: SessionUser = { id: 'u1', username: 'yaskarui', name: '亚斯卡鲁伊' };

function makeGame(id: string, title: string, hostId: string, players: string[]): Game {
  return {
    id,
    title,
    sport: 'volleyball',
    startsAt: '2026-12-20T19:00',
    court: 'west',
    maxPlayers: 12,
    status: 'open',
    hostId,
    registrations: players.map((playerId) => ({ playerId, name: playerId, position: null })),
  };
}

const games = [
  makeGame('hosted', '我发起的周五局', 'u1', ['u1', 'u2']),
  makeGame('joined', '我报名的周末局', 'u2', ['u1', 'u2']),
  makeGame('other', '别人的球局', 'u2', ['u2']),
];

function render() {
  return renderToString(
    <ProfileCenter
      user={user}
      games={games}
      mode="cloud"
      leavingId={null}
      onClose={() => undefined}
      onSignOut={() => undefined}
      onLeave={() => undefined}
      onOpenGame={() => undefined}
      onProfileSaved={() => undefined}
    />,
  );
}

describe('个人中心', () => {
  it('展示账户信息、球局统计和我的球局', () => {
    const html = render().replaceAll('<!-- -->', '');
    expect(html).toContain('个人中心');
    expect(html).toContain('@yaskarui');
    expect(html).toContain('我发起的');
    expect(html).toContain('我报名的');
    expect(html).toContain('我发起的周五局');
    expect(html).toContain('我报名的周末局');
    expect(html).not.toContain('别人的球局');
    expect(html).toContain('发起人');
    expect(html).toContain('已报名');
  });

  it('提供个人资料编辑与退出登录入口', () => {
    const html = render();
    expect(html).toContain('个人资料');
    expect(html).toContain('我的球局');
    expect(html).toContain('系统了解');
    expect(html).toContain('退出登录');
  });
});
