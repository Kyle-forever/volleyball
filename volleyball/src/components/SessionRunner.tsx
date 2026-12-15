import { formatDayTime, formatTime } from '../domain/draft';
import { rotationTimeLabel } from '../domain/plan';
import {
  executedRounds,
  finishRound,
  finishSession,
  isPresent,
  nextRoundIndex,
  openRound,
  presentIds,
  setAllAttendance,
  skipRound,
  startRound,
  summarize,
  toggleAttendance,
  type SessionState,
} from '../domain/session';
import { minPlayers } from '../domain/sports';
import { COURT_LABELS, courtSlotLabel, POSITION_LABELS, type Plan } from '../domain/types';
import type { Game } from '../data/games';
import { ReviewCard } from './ReviewCard';

interface SessionRunnerProps {
  game: Game;
  plan: Plan;
  session: SessionState | null;
  onCreate: () => void;
  onStartGame: () => void;
  onChange: (next: SessionState) => void;
  onReset: () => void;
}

const STATUS_LABEL = {
  checkin: '签到中',
  running: '比赛中',
  finished: '已结束',
} as const;

export function SessionRunner({ game, plan, session, onCreate, onStartGame, onChange, onReset }: SessionRunnerProps) {
  const allPlayers = plan.teams.flatMap((team) => team.players);
  const ids = allPlayers.map((player) => player.id);

  if (!session) {
    return (
      <section className="runner" id="session">
        <div className="runner-head">
          <div>
            <h2>开场执行</h2>
            <small>发布之后：签到 → 按局执行 → 打完自动生成复盘</small>
          </div>
          <button type="button" className="btn primary" onClick={onCreate}>
            开始这场球
          </button>
        </div>
        <p className="runner-empty">
          当前方案 {plan.format.teams} 队 × {plan.format.teamSize} 人、{plan.rotation.length} 局轮换。
          点「开始这场球」进入签到，实际到场人数会触发一次方案重算。
        </p>
      </section>
    );
  }

  const present = presentIds(session, ids);
  const summary = summarize(session, plan);
  const required = minPlayers(game.sport ?? 'volleyball', game.racketFormat ?? 'singles');

  return (
    <section className="runner" id="session">
      <div className="runner-head">
        <div>
          <h2>开场执行</h2>
          <small>
            {game.title} · {formatDayTime(game.startsAt)} · {COURT_LABELS[game.court]}
          </small>
        </div>
        <span className={`chip ${session.status}`}>{STATUS_LABEL[session.status]}</span>
      </div>

      {session.status === 'checkin' && (
        <>
          <div className="runner-stats">
            <span>
              已到 <strong>{present.length}</strong> / 计划 {ids.length} 人
            </span>
            <span className="muted">没来的人点一下名字即可取消；开打后按在场人数重算分队</span>
          </div>

          <div className="checkin">
            {allPlayers.map((player) => {
              const on = isPresent(session, player.id);
              const position = player.positions[0] ?? 'flexible';
              return (
                <button
                  type="button"
                  key={player.id}
                  className={`checkin-chip ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  onClick={() => onChange(toggleAttendance(session, player.id))}
                >
                  <span className="dot" />
                  <b>{player.name}</b>
                  <small>
                    {position === 'flexible' ? '灵活' : POSITION_LABELS[position]}
                    {player.source === 'estimated' ? ' · 预估' : ''}
                  </small>
                </button>
              );
            })}
          </div>

          <div className="runner-actions">
            <button type="button" className="btn" onClick={() => onChange(setAllAttendance(session, ids, true))}>
              全部到场
            </button>
            <button type="button" className="btn ghost" onClick={() => onChange(setAllAttendance(session, ids, false))}>
              全部未到
            </button>
            <button type="button" className="btn primary" disabled={present.length < required} onClick={onStartGame}>
              {present.length < required
                ? `至少 ${required} 人到场才能开局`
                : `开始比赛（按 ${present.length} 人分队）`}
            </button>
          </div>
        </>
      )}

      {session.status === 'running' && <RunningPanel session={session} plan={plan} onChange={onChange} />}

      {session.status === 'finished' && <ReviewCard summary={summary} onReset={onReset} />}
    </section>
  );
}

function RunningPanel({
  session,
  plan,
  onChange,
}: {
  session: SessionState;
  plan: Plan;
  onChange: (next: SessionState) => void;
}) {
  const open = openRound(session);
  const done = executedRounds(session);
  const nextIndex = nextRoundIndex(session, plan);
  const nextRound = nextIndex === null ? null : plan.rotation.find((round) => round.index === nextIndex);
  const currentRound = open ? plan.rotation.find((round) => round.index === open.index) : null;

  return (
    <>
      <div className="runner-stats">
        <span>
          完成 <strong>{done.length}</strong> / {plan.rotation.length} 局
        </span>
        <span>
          对局{' '}
          <strong>
            {done.reduce(
              (acc, log) => acc + (plan.rotation.find((r) => r.index === log.index)?.matches.length ?? 0),
              0,
            )}
          </strong>{' '}
          场
        </span>
        <span className="muted">每局结束后点「本局结束」，轮换表会自动推进到下一局</span>
      </div>

      {currentRound && (
        <div className="live">
          <div className="live-head">
            <b>{currentRound.label} 进行中</b>
            <span>{rotationTimeLabel(currentRound)}</span>
          </div>
          <div className="live-matches">
            {currentRound.matches.map((match) => (
              <div className="live-match" key={`${match.home}-${match.away}`}>
                <em>{courtSlotLabel(match.courtId)}</em>
                <b>
                  {match.home} vs {match.away}
                </b>
              </div>
            ))}
          </div>
          <div className="live-rest">
            轮休：{currentRound.resting.length > 0 ? currentRound.resting.join('、') : '无'}
          </div>
          <div className="runner-actions">
            <button type="button" className="btn primary" onClick={() => onChange(finishRound(session))}>
              本局结束
            </button>
            <button type="button" className="btn ghost" onClick={() => onChange(finishSession(session))}>
              提前结束整场
            </button>
          </div>
        </div>
      )}

      {!currentRound && (
        <div className="live idle">
          {nextRound ? (
            <>
              <div className="live-head">
                <b>下一局：{nextRound.label}</b>
                <span>{rotationTimeLabel(nextRound)}</span>
              </div>
              <div className="live-matches">
                {nextRound.matches.map((match) => (
                  <div className="live-match" key={`${match.home}-${match.away}`}>
                    <em>{courtSlotLabel(match.courtId)}</em>
                    <b>
                      {match.home} vs {match.away}
                    </b>
                  </div>
                ))}
              </div>
              <div className="runner-actions">
                <button type="button" className="btn primary" onClick={() => onChange(startRound(session, plan))}>
                  开始 {nextRound.label}
                </button>
                <button type="button" className="btn ghost" onClick={() => onChange(skipRound(session, plan))}>
                  这局跳过
                </button>
                <button type="button" className="btn ghost" onClick={() => onChange(finishSession(session))}>
                  结束整场
                </button>
              </div>
            </>
          ) : (
            <div className="runner-actions">
              <span className="muted">轮换表已经打完了，结束整场看复盘。</span>
              <button type="button" className="btn primary" onClick={() => onChange(finishSession(session))}>
                结束整场并复盘
              </button>
            </div>
          )}
        </div>
      )}

      {session.rounds.length > 0 && (
        <ol className="log">
          {session.rounds.map((log) => {
            const round = plan.rotation.find((item) => item.index === log.index);
            return (
              <li key={`${log.index}-${log.startedAt}`} className={log.skipped ? 'skipped' : ''}>
                <span>{round?.label ?? `第 ${log.index + 1} 局`}</span>
                <small>
                  {formatTime(log.startedAt)}
                  {log.endedAt ? `–${formatTime(log.endedAt)}` : '–现在'}
                  {log.skipped ? ' · 跳过' : ''}
                </small>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
