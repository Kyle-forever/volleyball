import { useEffect, useRef, useState } from 'react';
import type { Game } from '../data/games';
import { DetailBoundary } from './DetailBoundary';
import { RegisteredCourt } from './RegisteredCourt';
import { formatTime } from '../domain/draft';
import { SPORTS } from '../domain/sports';
import { estimateFeasibility } from '../domain/feasibility';
import { assessWeather, sliceWindow, type HourlySeries } from '../domain/weather';
import { GameManagement } from './GameManagement';
import type { GameManagementAction } from '../data/gameManagement';
import { GameFeasibility } from './GameFeasibility';
import { ReschedulePanel } from './ReschedulePanel';
import { COURT_LABELS, POSITION_LABELS, VOLLEYBALL_SIGNUP_POSITIONS, type PositionId } from '../domain/types';
import { validateMyPositions } from '../domain/gameEdit';

interface GameDetailsProps {
  game: Game | null;
  loading: boolean;
  userId?: string;
  userName?: string;
  onAuth: () => void;
  joining: boolean;
  leaving: boolean;
  onLeave: (game: Game) => void;
  manage?: (game: Game, action: GameManagementAction) => Promise<void>;
  onUpdatePositions?: (game: Game, positions: PositionId[]) => Promise<void>;
  forecast: HourlySeries | null;
  onJoin: (game: Game, positions: PositionId[]) => void;
  onSmartFill?: () => void;
  onRescheduled?: (gameId: string, startsAt: string) => void | Promise<void>;
}

export default function GameDetails({
  game,
  loading,
  userId,
  userName,
  onAuth,
  joining,
  leaving,
  forecast,
  onJoin,
  onLeave,
  manage,
  onUpdatePositions,
  onSmartFill,
  onRescheduled,
}: GameDetailsProps) {
  const [positions, setPositions] = useState<PositionId[]>([]);
  const [positionDraft, setPositionDraft] = useState<PositionId[]>([]);
  const [savingPositions, setSavingPositions] = useState(false);
  const [positionError, setPositionError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const gameId = game?.id;
  const registrations = game?.registrations;

  useEffect(() => heading.current?.focus(), [gameId]);
  useEffect(() => {
    if (!registrations) return;
    const mine = registrations.find((player) => player.playerId === userId);
    setPositionDraft(mine?.positions?.length ? mine.positions : mine?.position ? [mine.position] : []);
    setPositionError('');
  }, [gameId, userId, registrations]);

  if (!game) {
    return (
      <section className="game-detail">
        <a href="#games" className="game-detail-back">
          ← 返回球局列表
        </a>
        <h1 ref={heading} tabIndex={-1}>
          {loading ? '正在加载球局…' : '这场球局已不在列表中'}
        </h1>
      </section>
    );
  }

  const sport = game.sport ?? 'volleyball';
  const count = game.registrations.length;
  const seats = Math.max(0, game.maxPlayers - count);
  const joined = game.registrations.some((player) => player.playerId === userId);
  const full = seats === 0 || game.status === 'full';
  const closed = game.status !== 'open' && !full;
  const canManage = manage && userId === game.hostId && (game.status === 'open' || game.status === 'full');
  const needsPositions = sport === 'volleyball' && !joined && !full && !closed;
  const myRegistration = game.registrations.find((player) => player.playerId === userId);
  const currentPositions = myRegistration?.positions?.length
    ? myRegistration.positions
    : myRegistration?.position
      ? [myRegistration.position]
      : [];
  const positionsChanged =
    positionDraft.length !== currentPositions.length ||
    positionDraft.some((position) => !currentPositions.includes(position));
  const canEditPositions =
    Boolean(onUpdatePositions) &&
    sport === 'volleyball' &&
    joined &&
    (game.status === 'open' || game.status === 'full');
  const canSmartFill = Boolean(
    onSmartFill &&
    userId === game.hostId &&
    sport === 'volleyball' &&
    game.status === 'open' &&
    !full &&
    !closed &&
    new Date(game.startsAt).getTime() > Date.now(),
  );
  const estimate = estimateFeasibility({
    sport,
    target: game.maxPlayers,
    registrations: game.registrations.map((player) =>
      player.positions?.length ? player.positions : player.position ? [player.position] : [],
    ),
    indoor: game.indoor ?? false,
    weather: assessWeather(forecast ? sliceWindow(forecast, game.startsAt, game.durationMin ?? 120) : null, sport),
  });
  const date = new Date(game.startsAt);
  const dateLabel = Number.isNaN(date.getTime())
    ? '时间待定'
    : new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format(date) +
      ' ' +
      formatTime(game.startsAt);

  return (
    <section className="game-detail">
      <a href="#games" className="game-detail-back">
        ← 返回球局列表
      </a>
      <header className="game-detail-board">
        <div>
          <p className="game-detail-sport">
            {SPORTS[sport].label}
            {game.racketFormat && (game.racketFormat === 'doubles' ? ' · 双打' : ' · 单打')}
          </p>
          <h1 ref={heading} tabIndex={-1}>
            {game.title}
          </h1>
          <dl className="game-detail-meta">
            <div>
              <dt>时间</dt>
              <dd>{dateLabel}</dd>
            </div>
            <div>
              <dt>地点</dt>
              <dd>
                {game.venue || COURT_LABELS[game.court]} · {game.indoor ? '室内' : '室外'}
              </dd>
            </div>
          </dl>
        </div>
        <div className="game-detail-capacity">
          <span>已报名</span>
          <div>
            <strong>{count}</strong> / {game.maxPlayers} 人
          </div>
          <progress value={count} max={game.maxPlayers} aria-label="球局报名进度" />
          <span>{closed ? '报名已关闭' : full ? '已满员' : '还剩 ' + seats + ' 个空位'}</span>
        </div>
      </header>

      <section className="game-detail-roster" aria-labelledby="game-detail-players">
        <div className="game-detail-roster-head">
          <div>
            <h2 id="game-detail-players">{joined ? '同场球友' : '已报名球友'}</h2>
            <p aria-live="polite">
              {joined ? '你已报名 · ' : ''}
              {count} 人已报名
            </p>
          </div>
          <div className="game-detail-signup">
            {needsPositions && (
              <fieldset className="signup-positions" disabled={joining}>
                <legend>偏好位置 · 至少选 2 个</legend>
                {VOLLEYBALL_SIGNUP_POSITIONS.map((id) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={positions.includes(id)}
                      onChange={(event) =>
                        setPositions(
                          event.target.checked ? [...positions, id] : positions.filter((position) => position !== id),
                        )
                      }
                    />
                    {POSITION_LABELS[id]}
                  </label>
                ))}
                <small aria-live="polite">已选 {positions.length} 个</small>
              </fieldset>
            )}
            {joined ? (
              <button type="button" className="btn" disabled={leaving} onClick={() => onLeave(game)}>
                {leaving ? '正在退出…' : '退出球局'}
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                disabled={full || closed || joining || leaving || (needsPositions && positions.length < 2)}
                onClick={() => onJoin(game, sport === 'volleyball' ? positions : [])}
              >
                {joining ? '报名中…' : full ? '已满员' : closed ? '报名已关闭' : '加入球局'}
              </button>
            )}
          </div>
        </div>

        {canEditPositions && (
          <div className="game-detail-position-editor">
            <fieldset className="signup-positions" disabled={savingPositions}>
              <legend>我的位置 · 可随时调整</legend>
              {VOLLEYBALL_SIGNUP_POSITIONS.map((id) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    checked={positionDraft.includes(id)}
                    onChange={(event) =>
                      setPositionDraft(
                        event.target.checked
                          ? [...positionDraft, id]
                          : positionDraft.filter((position) => position !== id),
                      )
                    }
                  />
                  {POSITION_LABELS[id]}
                </label>
              ))}
              <small aria-live="polite">已选 {positionDraft.length} 个</small>
              {positionError && (
                <p className="game-detail-position-error" role="alert">
                  {positionError}
                </p>
              )}
            </fieldset>
            <button
              type="button"
              className="btn primary"
              disabled={savingPositions || !positionsChanged}
              onClick={() => {
                const invalid = validateMyPositions(positionDraft);
                if (invalid) {
                  setPositionError(invalid);
                  return;
                }
                if (!onUpdatePositions) return;
                setPositionError('');
                setSavingPositions(true);
                void onUpdatePositions(game, positionDraft)
                  .catch((cause: unknown) => {
                    setPositionError(cause instanceof Error ? cause.message : '位置保存失败，请重试');
                  })
                  .finally(() => setSavingPositions(false));
              }}
            >
              {savingPositions ? '保存中…' : '保存位置'}
            </button>
          </div>
        )}

        {(joined || canSmartFill) && (
          <div className="game-detail-tools">
            {joined && (
              <a className="game-detail-link game-chat-link" href={'#game=' + encodeURIComponent(game.id) + '&chat=1'}>
                局内聊天 <span aria-hidden="true">→</span>
              </a>
            )}
            {canSmartFill && (
              <div className="game-smart-fill-entry">
                <div className="game-smart-fill-copy">
                  <strong>
                    <span aria-hidden="true">✦</span> AI 智能补人 · 排球位置缺口分析
                  </strong>
                  <small>先分析排球位置缺口，再按可约时段和好友关系推荐球友，并通过私信发送邀请。</small>
                </div>
                <button type="button" className="btn primary" onClick={onSmartFill}>
                  开始补人
                </button>
              </div>
            )}
          </div>
        )}

        {count === 0 ? (
          <p className="game-detail-empty">还没有球友报名。</p>
        ) : (
          <ul className="game-detail-players">
            {game.registrations.map((player) => (
              <li key={player.playerId}>
                <span className="game-detail-avatar" aria-hidden="true">
                  {Array.from(player.name)[0] || '球'}
                </span>
                <span className="game-detail-player-name">{player.name}</span>
                <span className="game-detail-player-tags">
                  {player.playerId === game.hostId && (
                    <span className="game-detail-role game-detail-role--host">发起人</span>
                  )}
                  {player.playerId === userId && <span className="game-detail-role">我</span>}
                  {sport === 'volleyball' && (
                    <span className="game-detail-role signup-position-summary">
                      {player.positions?.length
                        ? player.positions.map((position) => POSITION_LABELS[position]).join('、')
                        : player.position
                          ? POSITION_LABELS[player.position]
                          : '未填位置'}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {onRescheduled && (
        <ReschedulePanel game={game} userId={userId} forecast={forecast} onRescheduled={onRescheduled} />
      )}
      {(joined || (userId && userId === game.hostId)) &&
        !closed &&
        (sport === 'volleyball' ? (
          <details className="tc-detail">
            <summary>正式阵容与站位 · {count} 人已报名</summary>
            {count > 0 ? (
              <DetailBoundary
                court
                key={JSON.stringify([game.id, game.registrations, game.courtIds, game.startsAt, game.durationMin])}
              >
                <RegisteredCourt game={game} currentUserId={userId} currentUserName={userName} />
              </DetailBoundary>
            ) : (
              <p>首位球友报名后即可模拟站位。</p>
            )}
          </details>
        ) : (
          <p className="lineup-only-note">正式阵容同步与站位演示目前仅支持排球，其他运动暂不提供。</p>
        ))}
      {canManage && <GameManagement game={game} manage={(action) => manage(game, action)} />}
      {!closed && <GameFeasibility estimate={estimate} signedIn={Boolean(userId)} onAuth={onAuth} />}
    </section>
  );
}
