import { useMemo, useState } from 'react';
import type { Game } from '../data/games';
import { formatDayTime } from '../domain/draft';
import { distanceToCourt, formatDistance, type Coords } from '../domain/geo';
import { SPORTS, type SportId } from '../domain/sports';
import { COURTS, COURT_LABELS, type CourtId } from '../domain/types';

interface GameListProps {
  games: Game[];
  coords?: Coords | null;
  locating?: boolean;
  onLocate?: () => void;
  /** 传入后锁定当前运动，只显示这项运动的球局，并隐藏运动筛选。 */
  lockedSport?: SportId;
}

type Filter = 'all' | 'open';
type CourtFilter = 'all' | CourtId;
export type SortOrder = 'time' | 'distance';

/** 纯筛选函数：可单独测试，组件只负责把状态传进来。 */
export function selectGames(
  games: Game[],
  options: {
    filter?: Filter;
    sport?: SportId | 'all';
    court?: CourtFilter;
    sort?: SortOrder;
    coords?: Coords | null;
  } = {},
): Game[] {
  const { filter = 'all', sport = 'all', court = 'all', sort = 'time', coords = null } = options;
  const list = games
    .filter((game) => (filter === 'all' ? true : game.status === 'open' && game.registrations.length < game.maxPlayers))
    .filter((game) => sport === 'all' || (game.sport ?? 'volleyball') === sport)
    .filter((game) => court === 'all' || game.court === court);
  if (sort === 'distance' && coords) {
    return [...list].sort(
      (a, b) =>
        distanceToCourt(a.court, coords) - distanceToCourt(b.court, coords) || a.startsAt.localeCompare(b.startsAt),
    );
  }
  return [...list].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export function GameList({ games, coords = null, locating = false, onLocate, lockedSport }: GameListProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [sport, setSport] = useState<SportId | 'all'>('all');
  const [court, setCourt] = useState<CourtFilter>('all');
  const [sortByDistance, setSortByDistance] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const activeSport = lockedSport ?? sport;

  const visible = useMemo(
    () =>
      selectGames(games, {
        filter,
        sport: activeSport,
        court,
        sort: sortByDistance ? 'distance' : 'time',
        coords,
      }),
    [games, filter, activeSport, court, sortByDistance, coords],
  );

  return (
    <section id="games" className="games-panel">
      <div className="section-head">
        <div>
          <h2>{lockedSport ? `今晚附近的${SPORTS[lockedSport].label}球局` : '今晚附近的球局'}</h2>
          <small>
            {lockedSport
              ? `当前只看${SPORTS[lockedSport].label}球局，可按时间或距离排序，点查看详情可看报名名单`
              : '按时间或距离排序，可按运动和球场筛选，点查看详情可看报名名单'}
          </small>
        </div>
        <div className="actions">
          <button
            type="button"
            className={`btn ${sortByDistance ? 'primary' : ''}`}
            disabled={locating}
            onClick={() => {
              const next = !sortByDistance;
              setSortByDistance(next);
              if (next && !coords) onLocate?.();
            }}
          >
            {locating ? '定位中…' : sortByDistance ? '⌖ 距离优先' : '⌖ 用我的位置'}
          </button>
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

      {!lockedSport && (
        <label className="field">
          按运动筛选
          <select value={sport} onChange={(event) => setSport(event.target.value as SportId | 'all')}>
            <option value="all">全部运动</option>
            {Object.entries(SPORTS).map(([id, item]) => (
              <option key={id} value={id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="filters court-filters" role="group" aria-label="按球场筛选">
        <button type="button" className={`chip ${court === 'all' ? 'active' : ''}`} onClick={() => setCourt('all')}>
          全部球场
        </button>
        {COURTS.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`chip ${court === item.id ? 'active' : ''}`}
            onClick={() => setCourt(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="games">
        {visible.length === 0 ? (
          <div className="empty">
            {lockedSport
              ? `暂时还没有${SPORTS[lockedSport].label}球局，往下滑发起第一场。`
              : '暂时还没有球局，往下滑发起第一场。'}
          </div>
        ) : (
          visible.map((game) => {
            const seats = Math.max(0, game.maxPlayers - game.registrations.length);
            const full = seats === 0 || game.status === 'full';
            return (
              <article className="game" key={game.id}>
                <div className="game-bar">
                  <span>{formatDayTime(game.startsAt, now)}</span>
                  <span className="badge">{full ? '已满员' : game.status === 'open' ? '约球中' : '已关闭'}</span>
                </div>
                <h3>{game.title}</h3>
                <div className="place">
                  ⌖ {game.venue || COURT_LABELS[game.court]}
                  {coords ? ` · 距我 ${formatDistance(distanceToCourt(game.court, coords))}` : ''}
                </div>
                <div className="game-details">
                  <span>{game.indoor ? '室内' : '室外'}</span>
                  <span>
                    {SPORTS[game.sport ?? 'volleyball'].label}
                    {game.racketFormat ? (game.racketFormat === 'doubles' ? ' · 双打' : ' · 单打') : ''}
                  </span>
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
                  <a className="join game-detail-link" href={'#game=' + encodeURIComponent(game.id)}>
                    查看详情 →
                  </a>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
