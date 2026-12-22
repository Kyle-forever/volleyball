import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ReschedulePanel } from './ReschedulePanel';
import type { Game } from '../data/games';
import type { HourlySeries } from '../domain/weather';

function localISO(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function makeForecast(base: Date, start: Date): HourlySeries {
  const time: string[] = [];
  const wind: number[] = [];
  const gust: number[] = [];
  const precip: number[] = [];
  const badStart = start.getTime();
  const badEnd = start.getTime() + 2 * 3_600_000;
  for (let index = 0; index < 72; index += 1) {
    const date = new Date(base.getTime() + index * 3_600_000);
    time.push(localISO(date));
    wind.push(5);
    gust.push(10);
    precip.push(date.getTime() >= badStart && date.getTime() <= badEnd ? 85 : 5);
  }
  return { time, wind, gust, precip };
}

function makeGame(startsAt: string): Game {
  return {
    id: 'game-1',
    sport: 'volleyball',
    title: '周五夜场',
    startsAt,
    durationMin: 120,
    maxPlayers: 12,
    hostId: 'host',
    status: 'open',
    court: 'west',
    registrations: ['host', 'p1', 'p2', 'p3'].map((id) => ({ playerId: id, name: id, position: 'setter' as const })),
  };
}

describe('球局天气改期面板', () => {
  it('天气风险时提醒所有人，只有发起人能看到发起投票入口', () => {
    const base = new Date(Date.now() + 24 * 3_600_000);
    base.setMinutes(0, 0, 0);
    const start = new Date(base.getTime() + 18 * 3_600_000);
    const game = makeGame(localISO(start));
    const forecast = makeForecast(base, start);
    const hostHtml = renderToStaticMarkup(
      <ReschedulePanel game={game} userId="host" forecast={forecast} onRescheduled={() => {}} />,
    );
    const playerHtml = renderToStaticMarkup(
      <ReschedulePanel game={game} userId="p1" forecast={forecast} onRescheduled={() => {}} />,
    );
    expect(hostHtml).toContain('建议改期');
    expect(hostHtml).toContain('发起改期投票');
    expect(hostHtml).toContain('可选时段由天气数据选出');
    expect(playerHtml).toContain('建议改期');
    expect(playerHtml).not.toContain('发起改期投票');
  });

  it('天气适合开局时不催促发起人改期', () => {
    const base = new Date(Date.now() + 24 * 3_600_000);
    base.setMinutes(0, 0, 0);
    const start = new Date(base.getTime() + 18 * 3_600_000);
    const forecast = makeForecast(base, start);
    forecast.precip = forecast.precip.map(() => 5);
    const html = renderToStaticMarkup(
      <ReschedulePanel
        game={makeGame(localISO(start))}
        userId="host"
        forecast={forecast}
        onRescheduled={() => {}}
      />,
    );
    expect(html).toContain('当前天气适合开局');
    expect(html).not.toContain('发起改期投票');
  });

  it('未登录时只提示登录报名，不渲染投票操作', () => {
    const base = new Date(Date.now() + 24 * 3_600_000);
    base.setMinutes(0, 0, 0);
    const start = new Date(base.getTime() + 18 * 3_600_000);
    const html = renderToStaticMarkup(
      <ReschedulePanel
        game={makeGame(localISO(start))}
        forecast={makeForecast(base, start)}
        onRescheduled={() => {}}
      />,
    );
    expect(html).toContain('登录并报名后');
    expect(html).not.toContain('发起改期投票');
  });
});
