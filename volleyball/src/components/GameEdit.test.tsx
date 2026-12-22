import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Game } from '../data/games';
import GameDetails from './GameDetails';
import { GameManagement } from './GameManagement';

const game: Game = {
  sport: 'volleyball',
  id: 'match-edit',
  hostId: 'captain',
  court: 'west',
  title: '周五排球局',
  startsAt: '2026-12-25T18:30',
  venue: '体育馆二楼',
  indoor: true,
  status: 'open',
  maxPlayers: 12,
  registrations: [
    { playerId: 'captain', name: '队长', position: 'setter', positions: ['setter', 'libero'] },
    { playerId: 'member', name: '队员', position: 'outside' },
  ],
};

function renderDetails(userId: string, sport: Game['sport'] = 'volleyball') {
  const noop = () => {};
  return renderToStaticMarkup(
    <GameDetails
      game={{ ...game, sport }}
      loading={false}
      userId={userId}
      joining={false}
      leaving={false}
      onAuth={noop}
      forecast={null}
      onJoin={noop}
      onLeave={noop}
      onUpdatePositions={async () => {}}
      manage={async () => {}}
    />,
  );
}

it('已报名的排球球友可以调整自己的位置，非排球不显示', () => {
  const html = renderDetails('member');
  expect(html).toContain('我的位置 · 可随时调整');
  expect(html).toContain('保存位置');
  expect(renderDetails('visitor')).not.toContain('我的位置 · 可随时调整');
  expect(renderDetails('member', 'football')).not.toContain('我的位置 · 可随时调整');
});

it('房主可以修改已经发布球局的时间和地点', () => {
  const html = renderDetails('captain');
  expect(html).toContain('修改时间与地点');
  expect(html).toContain('保存时间与地点');
  expect(renderDetails('member')).not.toContain('修改时间与地点');
});

it('管理表单带出当前时间、地点和场地', () => {
  const html = renderToStaticMarkup(<GameManagement game={game} manage={async () => {}} />);
  expect(html).toContain('value="2026-12-25T18:30"');
  expect(html).toContain('value="体育馆二楼"');
  expect(html).toContain('保存时间与地点');
});
