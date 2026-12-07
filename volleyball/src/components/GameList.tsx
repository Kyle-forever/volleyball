import { useMemo, useState } from 'react';
import type { Game } from '../data/games';
import { formatDayTime } from '../domain/draft';
import { COURT_LABELS } from '../domain/types';

interface GameListProps {
  games: Game[];
  joiningId: string | null;
  onJoin: (game: Game) => void;
}

type Filter = 'all' | 'open';

export function GameList({ games, joiningId, onJoin }: GameListProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [now, setNow] = useState(() => new Date());

  const visible = useMemo(() => {
    const list = filter === 'all' ? games : games.filter((game) => game.registrations.length < game.maxPlayers);
    return [...list].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }, [games, filter]);

  return (
    <section>
      <div className="section-head">
        <div>
          <h2>今晚附近的球局</h2>
          <small>按时间排序，点进去看空位和位置需求</small>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setNow(new Date())}>
            ↻ 刷新时间
          </button>
        </div>
      </div>

      <div className="filters" role="tablist" aria-label="球局筛选">
        <button type="button" className={`chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
          全部
        </button>
        <button type="button" className={`chip ${filter === 'open' ? 'active' : ''}`} onClick={() => setFilter('open')}>
          还有空位
        </button>
      </div>

      <div className="games">
        {visible.length === 0 ? (
          <div className="empty">暂时还没有球局，往下滑发起第一场。</div>
        ) : (
          visible.map((game) => {
            const seats = Math.max(0, game.maxPlayers - game.registrations.length);
            const full = seats === 0;
            return (
              <article className="game" key={game.id}>
                <div className="game-bar">
                  <span>{formatDayTime(game.startsAt, now)}</span>
                  <span className="badge">{full ? '已满员' : '约球中'}</span>
                </div>
                <h3>{game.title}</h3>
                <div className="place">⌖ {COURT_LABELS[game.court]} · 校园内</div>
                <div className="game-details">
                  <span>◉ 室外</span>
                  <span>♧ 野球局</span>
                  <span>◷ {game.maxPlayers} 人</span>
                </div>
                <div className="roster">
                  <div className="faces" aria-hidden="true">
                    {game.registrations.slice(0, 4).map((item) => (
                      <span className="face" key={item.playerId}>
                        {item.name.slice(0, 1)}
                      </span>
                    ))}
                    <span className="slots">
                      <strong>{seats}</strong> 个空位
                    </span>
                  </div>
                  <button
                    type="button"
                    className="join"
                    disabled={full || joiningId === game.id}
                    onClick={() => onJoin(game)}
                  >
                    {joiningId === game.id ? '报名中…' : full ? '已满员' : '加入球局 →'}
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
