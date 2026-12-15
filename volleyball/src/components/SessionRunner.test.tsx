import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Game } from '../data/games';
import { createDefaultDraft } from '../domain/draft';
import { buildPlan, synthesizePlayers } from '../domain/plan';
import { createSession, finishRound, finishSession, startRound, toggleAttendance } from '../domain/session';
import type { Plan } from '../domain/types';
import { SessionRunner } from './SessionRunner';

function fixture(): { game: Game; plan: Plan; playerIds: string[] } {
  const draft = { ...createDefaultDraft(new Date('2026-12-07T10:00:00')), targetPlayers: 18 };
  const players = synthesizePlayers(draft);
  const plan = buildPlan({ draft, players });
  const game: Game = {
    id: 'g-1',
    title: '周五晚 · 18 人局',
    startsAt: draft.startsAt,
    court: 'west',
    maxPlayers: 18,
    status: 'open',
    hostId: 'demo-user',
    registrations: players.map((player) => ({ playerId: player.id, name: player.name, position: null })),
  };
  return { game, plan, playerIds: players.map((player) => player.id) };
}

const noop = () => undefined;

describe('开场执行面板', () => {
  it('还没开始时给出“开始这场球”入口', () => {
    const { game, plan } = fixture();
    const html = renderToString(
      <SessionRunner
        game={game}
        plan={plan}
        session={null}
        onCreate={noop}
        onStartGame={noop}
        onChange={noop}
        onReset={noop}
      />,
    );
    expect(html).toContain('开场执行');
    expect(html).toContain('开始这场球');
  });

  it('签到态展示到场人数与开局按钮', () => {
    const { game, plan, playerIds } = fixture();
    let session = createSession(game.id, plan, playerIds);
    session = toggleAttendance(session, playerIds[0]!);

    const html = renderToString(
      <SessionRunner
        game={game}
        plan={plan}
        session={session}
        onCreate={noop}
        onStartGame={noop}
        onChange={noop}
        onReset={noop}
      />,
    );
    expect(html).toContain('签到中');
    expect(html).toContain('已到');
    expect(html).toContain('开始比赛（按 17 人分队）');
  });

  it('执行中展示当前局与结束按钮', () => {
    const { game, plan, playerIds } = fixture();
    const session = startRound(createSession(game.id, plan, playerIds), plan);
    const html = renderToString(
      <SessionRunner
        game={game}
        plan={plan}
        session={session}
        onCreate={noop}
        onStartGame={noop}
        onChange={noop}
        onReset={noop}
      />,
    );
    expect(html).toContain('比赛中');
    expect(html).toContain('进行中');
    expect(html).toContain('本局结束');
  });

  it('结束后展示复盘指标与建议', () => {
    const { game, plan, playerIds } = fixture();
    let session = createSession(game.id, plan, playerIds);
    session = startRound(session, plan);
    session = finishRound(session);
    session = finishSession(session);

    const html = renderToString(
      <SessionRunner
        game={game}
        plan={plan}
        session={session}
        onCreate={noop}
        onStartGame={noop}
        onChange={noop}
        onReset={noop}
      />,
    );
    expect(html).toContain('本场复盘');
    expect(html).toContain('上场公平差');
    expect(html).toContain('场地利用率');
    expect(html).toContain('本次完成 1/3 局');
  });
});
