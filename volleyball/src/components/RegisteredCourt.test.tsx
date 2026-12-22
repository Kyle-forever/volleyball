import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect } from 'vitest';
import GameDetails from './GameDetails';
import type { Game } from '../data/games';
function render(userId: string, count: number, sport: Game['sport'] = 'volleyball') {
  const game: Game = {
    sport,
    id: 'match',
    hostId: 'captain',
    court: 'west',
    title: '练习',
    startsAt: '2026-12-25T18:30',
    status: 'open',
    maxPlayers: 12,
    registrations: Array.from({ length: count }, (_, i) => ({
      playerId: String(i),
      name: '学生' + i,
      position: 'setter',
    })),
  };
  const noop = () => {};
  return renderToStaticMarkup(
    <GameDetails
      game={game}
      loading={false}
      userId={userId}
      joining={false}
      leaving={false}
      onAuth={noop}
      forecast={null}
      onJoin={noop}
      onLeave={noop}
    />,
  );
}
it('队长与队员可以演练，旁观者和其他项目不显示排球场', () => {
  expect(render('captain', 4)).toContain('双方轮转');
  expect(render('0', 4)).toContain('排球动态分队');
  expect(render('0', 4)).toContain('双方轮转');
  expect(render('0', 4)).toContain('复原站位');
  expect(render('visitor', 4)).not.toContain('双方轮转');
  expect(render('0', 4, 'football')).not.toContain('双方轮转');
  expect(render('0', 4, 'football')).toContain('正式阵容同步与站位演示目前仅支持排球');
});
it('真实报名不足时用空缺补位，退出后重新计算', () => {
  for (const count of [1, 2, 3, 4, 5, 6]) {
    const html = render('0', count);
    expect(html.match(/data-zone=/g)).toHaveLength(12);
    expect(html.match(/tc-vacant/g)).toHaveLength(12 - count);
  }
});
it('当前球员在球场上高亮自己的位置，已报名成员和发起人都能发布同步', () => {
  expect(render('0', 4)).toContain('tc-me-tag');
  expect(render('captain', 4)).toContain('发布正式阵容');
  expect(render('captain', 4)).toContain('确认同步给所有人');
  expect(render('0', 4)).toContain('发布正式阵容');
  expect(render('0', 4)).toContain('确认同步给所有人');
  expect(render('visitor', 4)).not.toContain('正式阵容与站位');
});
it('普通成员只能编辑自己的站位，发起人可以编辑全部站位', () => {
  const member = render('0', 4);
  expect(member.match(/data-editable="true"/g)).toHaveLength(1);
  expect(member).toMatch(/data-player="0"[^>]*data-editable="true"/);
  expect(member).not.toContain('智能平衡');
  expect(member).not.toContain('重新分队');
  expect(member).toContain('队轮转');
  expect(member).toContain('双方轮转');
  expect(member).toContain('复原站位');
  const host = render('captain', 4);
  expect(host.match(/data-editable="true"/g)).toHaveLength(12);
  expect(host).toContain('智能平衡');
  expect(host).toContain('重新分队');
});
