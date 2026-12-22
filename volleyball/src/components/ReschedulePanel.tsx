import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Game } from '../data/games';
import {
  cancelReschedulePoll,
  confirmReschedule,
  createReschedulePoll,
  listRescheduleMessages,
  subscribeRescheduleMessages,
  voteReschedulePoll,
} from '../data/reschedule';
import {
  activeReschedulePoll,
  formatRescheduleTime,
  latestReschedulePoll,
  parseReschedulePolls,
  tallyRescheduleVotes,
  type RescheduleEventMessage,
} from '../domain/reschedule';
import { assessWeather, findAlternativeWindows, sliceWindow, verdictLabel, type HourlySeries } from '../domain/weather';

interface ReschedulePanelProps {
  game: Game;
  userId?: string;
  forecast: HourlySeries | null;
  onRescheduled: (gameId: string, startsAt: string) => void | Promise<void>;
}

export function ReschedulePanel({ game, userId, forecast, onRescheduled }: ReschedulePanelProps) {
  const sport = game.sport ?? 'volleyball';
  const durationMin = game.durationMin ?? 120;
  const joined = Boolean(userId && game.registrations.some((player) => player.playerId === userId));
  const isHost = Boolean(userId && userId === game.hostId);
  const activeGame = (game.status === 'open' || game.status === 'full') && new Date(game.startsAt).getTime() > Date.now();
  const canRead = Boolean(userId && joined && activeGame);

  const [messages, setMessages] = useState<RescheduleEventMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [reason, setReason] = useState('');
  const loadVersion = useRef(0);

  const load = useCallback(async () => {
    if (!canRead || !userId) {
      setMessages([]);
      return;
    }
    const version = ++loadVersion.current;
    try {
      const latest = await listRescheduleMessages(game.id);
      if (version !== loadVersion.current) return;
      setMessages(latest);
      setLoadError('');
    } catch (error) {
      if (version !== loadVersion.current) return;
      setLoadError(error instanceof Error ? error.message : '改期信息加载失败，请刷新后重试。');
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [canRead, game.id, userId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!canRead) {
      setMessages([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    void load();
    const reload = () => {
      void load();
    };
    const unsubscribe = subscribeRescheduleMessages(game.id, reload);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, 15_000);
    window.addEventListener('focus', reload);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener('focus', reload);
      loadVersion.current += 1;
    };
  }, [canRead, game.id, load]);

  const voterIds = useMemo(
    () => new Set(game.registrations.map((player) => player.playerId)),
    [game.registrations],
  );
  const polls = useMemo(
    () => parseReschedulePolls(messages, game.hostId ?? '', game.startsAt, voterIds),
    [messages, game.hostId, game.startsAt, voterIds],
  );
  const activePoll = activeReschedulePoll(polls);
  const latestPoll = latestReschedulePoll(polls);

  const weather = useMemo(() => {
    if (!forecast) return null;
    return assessWeather(sliceWindow(forecast, game.startsAt, durationMin), sport);
  }, [forecast, game.startsAt, durationMin, sport]);
  const weatherAlert =
    forecast && !game.indoor && activeGame && weather && weather.window && weather.verdict !== 'good' ? weather : null;
  const alternatives = useMemo(() => {
    if (!forecast || game.indoor || !activeGame) return [];
    return findAlternativeWindows(forecast, game.startsAt, durationMin, 2, sport);
  }, [forecast, game.indoor, activeGame, game.startsAt, durationMin, sport]);

  const tally = activePoll ? tallyRescheduleVotes(activePoll, voterIds) : null;
  const myVote = activePoll && userId ? activePoll.votes[userId] : undefined;
  const canCreatePoll = Boolean(
    isHost && joined && activeGame && !activePoll && alternatives.length > 0 && weatherAlert,
  );

  async function run(action: string, work: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(action);
    setActionError('');
    setNotice('');
    try {
      await work();
      setNotice(success);
      await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '操作失败，请稍后重试。');
    } finally {
      setBusy('');
    }
  }

  async function handleCreate() {
    const options = alternatives.map((item) => item.window.startISO);
    await run(
      'create',
      () => createReschedulePoll(game, userId ?? '', options, reason.trim()),
      '已发起改期投票，报名球友可在详情页投票。',
    );
  }

  async function handleVote(index: number) {
    if (!activePoll) return;
    await run(
      `vote-${index}`,
      () => voteReschedulePoll(game.id, userId ?? '', activePoll.id, index),
      '已记录你的投票；投票期间可以重新选择。',
    );
  }

  async function handleCancel() {
    if (!activePoll) return;
    await run(
      'cancel',
      () => cancelReschedulePoll(game, userId ?? '', activePoll.id),
      '已取消本次改期投票。',
    );
  }

  async function handleConfirm(index: number) {
    if (!activePoll) return;
    const startsAt = activePoll.options[index];
    if (!startsAt) return;
    await run(
      `confirm-${index}`,
      async () => {
        await confirmReschedule(game, userId ?? '', activePoll.id, index, startsAt);
        await onRescheduled(game.id, startsAt);
      },
      '已确认改期，正式阵容已失效，将按新时间重新自动分队。',
    );
  }

  if (!activeGame) return null;

  return (
    <section className="reschedule-panel" aria-labelledby={`reschedule-title-${game.id}`}>
      <div className="reschedule-head">
        <div>
          <h2 id={`reschedule-title-${game.id}`}>开球前天气与改期</h2>
          <p>天气变化时由发起人发起投票，报名球友一起决定是否改期；确认后所有人会看到新时间。</p>
        </div>
      </div>

      {weatherAlert && (
        <div
          className={`reschedule-alert${weatherAlert.verdict === 'reschedule' ? ' reschedule-alert--bad' : ''}`}
          role="alert"
        >
          <strong>
            {verdictLabel(weatherAlert.verdict)} · {weatherAlert.headline}
          </strong>
          {weatherAlert.reasons.length > 0 && <p>{weatherAlert.reasons[0]}</p>}
        </div>
      )}

      {!userId ? (
        <p className="reschedule-hint">登录并报名后，可以查看和参与改期投票。</p>
      ) : !joined ? (
        isHost ? (
          <p className="reschedule-hint">发起人需先报名，才能在本页发起改期投票。</p>
        ) : (
          <p className="reschedule-hint">报名后才能查看和参与改期投票。</p>
        )
      ) : (
        <>
          {loadError && (
            <p className="reschedule-error" role="alert">
              {loadError}
            </p>
          )}
          {actionError && (
            <p className="reschedule-error" role="alert">
              {actionError}
            </p>
          )}
          {notice && (
            <p className="reschedule-notice" role="status">
              {notice}
            </p>
          )}

          {activePoll && tally && (
            <div className="reschedule-poll">
              <div className="reschedule-poll-head">
                <h3>改期投票进行中</h3>
                <span>
                  已投 {tally.votedCount} / {game.registrations.length} 人
                </span>
              </div>
              <p className="reschedule-poll-meta">
                原时间：{formatRescheduleTime(activePoll.originalStartsAt)}
                {activePoll.reason ? ` · 原因：${activePoll.reason}` : ''}
              </p>
              <ul className="reschedule-options">
                {activePoll.options.map((option, index) => (
                  <li key={option}>
                    <button
                      type="button"
                      className={`reschedule-option${myVote === index ? ' is-selected' : ''}`}
                      disabled={Boolean(busy)}
                      aria-pressed={myVote === index}
                      onClick={() => void handleVote(index)}
                    >
                      <span>{formatRescheduleTime(option)}</span>
                      <small>{tally.byOption[index] ?? 0} 票</small>
                    </button>
                    {isHost && (
                      <button
                        type="button"
                        className="btn reschedule-confirm"
                        disabled={Boolean(busy)}
                        onClick={() => void handleConfirm(index)}
                      >
                        确认改到此时段
                      </button>
                    )}
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    className={`reschedule-option${myVote === -1 ? ' is-selected' : ''}`}
                    disabled={Boolean(busy)}
                    aria-pressed={myVote === -1}
                    onClick={() => void handleVote(-1)}
                  >
                    <span>保留原时间</span>
                    <small>{tally.keepOriginal} 票</small>
                  </button>
                </li>
              </ul>
              {isHost && (
                <div className="reschedule-actions">
                  <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void handleCancel()}>
                    取消本次投票
                  </button>
                </div>
              )}
              <p className="reschedule-hint">发起人可汇总票数后直接确认某个候选时段；确认后所有人都会收到新的球局时间。</p>
            </div>
          )}

          {!activePoll && latestPoll?.status === 'accepted' && latestPoll.decidedStartsAt && (
            <p className="reschedule-result" role="status">
              已确认改期到 {formatRescheduleTime(latestPoll.decidedStartsAt)}，正式阵容已失效并等待发起人重新发布。
            </p>
          )}
          {!activePoll && latestPoll?.status === 'cancelled' && (
            <p className="reschedule-result" role="status">
              上一次改期投票已取消，球局仍按原时间进行。
            </p>
          )}

          {canCreatePoll && isHost && (
            <div className="reschedule-create">
              <h3>发起改期投票</h3>
              <p className="reschedule-poll-meta">可选时段由天气数据选出，最多 2 个；球友也可以投票保留原时间。</p>
              <ul className="reschedule-options">
                {alternatives.map((item) => (
                  <li key={item.window.startISO}>
                    <div className="reschedule-candidate">
                      <span>{formatRescheduleTime(item.window.startISO)}</span>
                      <small>{verdictLabel(item.assessment.verdict)}</small>
                    </div>
                  </li>
                ))}
              </ul>
              <label className="field reschedule-reason">
                改期原因（可选）
                <input
                  type="text"
                  maxLength={80}
                  value={reason}
                  disabled={Boolean(busy)}
                  placeholder="例如：预报有雨，场地湿滑"
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn primary"
                disabled={Boolean(busy) || loading || !userId}
                onClick={() => void handleCreate()}
              >
                {busy === 'create' ? '正在发起…' : '发起改期投票'}
              </button>
              <p className="reschedule-hint">投票会出现在局内聊天，报名球友可在本页直接投票。</p>
            </div>
          )}
          {!activePoll && !latestPoll && isHost && !forecast && (
            <p className="reschedule-hint">天气数据加载后，可在这里发起改期投票。</p>
          )}
          {!activePoll && isHost && forecast && !game.indoor && !weatherAlert && (
            <p className="reschedule-hint">当前天气适合开局；天气转差时会在这里提示改期。</p>
          )}
          {!activePoll && isHost && forecast && !game.indoor && weatherAlert && alternatives.length === 0 && (
            <p className="reschedule-hint">当前天气范围内没有更合适的时段；可以稍后刷新天气再试。</p>
          )}
          {!activePoll && !isHost && !latestPoll && (
            <p className="reschedule-hint">暂时没有改期投票。发起人可在天气变化时发起投票。</p>
          )}
        </>
      )}
    </section>
  );
}
