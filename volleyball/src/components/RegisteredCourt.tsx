import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Game } from '../data/games';
import { createDefaultDraft } from '../domain/draft';
import { applyTeams } from '../domain/court';
import { buildPlan } from '../domain/plan';
import type { PlayerInput, Plan } from '../domain/types';
import { buildLineupSnapshot, lineupsDiffer, resolveLineup, rosterIdsOf, type LineupSnapshot } from '../domain/lineup';
import { fetchLineup, publishLineup, subscribeLineup } from '../data/lineups';
import { TacticalCourt } from './TacticalCourt';

function publishedTimeLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function playersFromGame(game: Game): PlayerInput[] {
  return game.registrations.map((registration, index) => ({
    id: registration.playerId || 'reg-' + index,
    name: registration.name,
    source: 'registration',
    skill: registration.skillLevel === 'advanced' ? 4 : registration.skillLevel === 'newbie' ? 2 : 3,
    positions: registration.positions?.length ? registration.positions : [registration.position ?? 'flexible'],
  }));
}

export function RegisteredCourt({
  game,
  currentUserId,
  currentUserName,
}: {
  game: Game;
  currentUserId?: string;
  currentUserName?: string;
}) {
  if ((game.sport ?? 'volleyball') !== 'volleyball') {
    return (
      <div className="lineup-sync">
        <div className="lineup-sync-head">
          <div>
            <strong>正式阵容同步</strong>
            <span className="lineup-status">仅支持排球</span>
          </div>
        </div>
        <p className="lineup-guide">正式阵容发布、同步与站位演示目前仅支持排球，其他运动暂不提供。</p>
      </div>
    );
  }
  return <VolleyballCourt game={game} currentUserId={currentUserId} currentUserName={currentUserName} />;
}

function VolleyballCourt({
  game,
  currentUserId,
  currentUserName,
}: {
  game: Game;
  currentUserId?: string;
  currentUserName?: string;
}) {
  const isHost = Boolean(currentUserId && currentUserId === game.hostId);
  const canPublish = Boolean(currentUserId);

  const { draft, base, rosterIds } = useMemo(() => {
    const courtIds = game.courtIds?.length ? game.courtIds : [game.court];
    const draft = {
      ...createDefaultDraft(),
      sport: game.sport ?? 'volleyball',
      startsAt: game.startsAt,
      durationMin: game.durationMin ?? 120,
      courtIds,
      maxCourts: courtIds.length,
      targetPlayers: game.registrations.length,
    };
    const players = playersFromGame(game);
    return {
      draft,
      base: buildPlan({ draft, players }),
      rosterIds: rosterIdsOf(players),
    };
  }, [game]);

  const [official, setOfficial] = useState<LineupSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState('');
  const [localPlan, setLocalPlan] = useState<Plan | null>(null);
  const lastOfficialKey = useRef('');

  const resolved = useMemo(() => resolveLineup(base, official, rosterIds), [base, official, rosterIds]);
  const officialKey = official ? JSON.stringify(official) : '';

  useEffect(() => {
    if (lastOfficialKey.current === officialKey) return;
    lastOfficialKey.current = officialKey;
    setLocalPlan(null);
  }, [officialKey]);

  const refresh = useCallback(async () => {
    try {
      const snapshot = await fetchLineup(game.id);
      setOfficial(snapshot);
      setLoaded(true);
      setSyncError('');
    } catch (error) {
      setLoaded(true);
      setSyncError(error instanceof Error ? error.message : '正式阵容同步失败，请稍后重试。');
    }
  }, [game.id]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!active) return;
      await refresh();
    };
    void load();
    const unsubscribe = subscribeLineup(game.id, () => void load());
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const onFocus = () => void load();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [game.id, refresh]);

  const plan = localPlan ?? resolved.plan;
  const status = resolved.status;
  const hasUnsyncedChanges = Boolean(localPlan && lineupsDiffer(plan, resolved.plan));

  function handleDiscard() {
    setLocalPlan(null);
    setMessage(status === 'official' ? '已撤销未同步调整，恢复为正式阵容。' : '已撤销未同步调整，恢复为当前自动分队。');
    setSyncError('');
  }

  const handleEdit = useCallback(
    (rows: PlayerInput[][] | null) => {
      if (!rows) {
        setLocalPlan(null);
        setMessage('');
        return;
      }
      setLocalPlan(applyTeams(base, rows));
      setMessage('');
    },
    [base],
  );

  async function handlePublish() {
    if (!canPublish || publishing || !base.teams.length) return;
    setPublishing(true);
    setMessage('');
    setSyncError('');
    try {
      const snapshot = buildLineupSnapshot(game.id, plan, {
        id: currentUserId ?? '',
        name: currentUserName ?? (isHost ? '队长' : '球友'),
      });
      const saved = await publishLineup(snapshot);
      setOfficial(saved);
      setMessage('已确认并同步给所有已报名球友，他们的页面会自动更新。');
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : '正式阵容发布失败，请重试。');
    } finally {
      setPublishing(false);
    }
  }

  const statusText = !loaded
    ? '正在同步正式阵容…'
    : status === 'official' && official
      ? `正式阵容 · ${official.publisherName} 于 ${publishedTimeLabel(official.publishedAt)} 发布`
      : status === 'stale'
        ? '报名名单有变化，原正式阵容已失效；当前为最新自动分队，等待球友重新发布。'
        : '尚无正式阵容，当前显示自动分队草稿。';

  const guideText =
    status === 'official'
      ? isHost
        ? '你正在查看正式阵容；移动站位后点击“确认同步给所有人”，其他队员会立即看到更新。'
        : '你正在查看正式阵容；带“我”标记的位置就是你的站位，你可以调整自己的站位或位置偏好，点击“确认同步给所有人”后其他球友会立即看到更新。'
      : status === 'stale'
        ? isHost
          ? '报名名单有变化，请重新确认站位并点击“确认同步给所有人”。'
          : '报名名单有变化，请重新调整自己的站位并点击“确认同步给所有人”。'
        : isHost
          ? '调整好站位后点击“确认同步给所有人”，所有已报名队员会看到同一份阵容。'
          : '你可以调整自己的站位或位置偏好，点击“确认同步给所有人”后，所有已报名球友会看到同一份阵容。';

  return (
    <div className="lineup-sync">
      <div className="lineup-sync-head">
        <div>
          <strong>正式阵容同步</strong>
          <span className={`lineup-status lineup-status--${loaded ? status : 'loading'}`}>{statusText}</span>
        </div>
        {canPublish && (
          <button
            type="button"
            className="btn primary"
            disabled={publishing || !loaded || !base.teams.length}
            onClick={() => void handlePublish()}
          >
            {publishing
              ? '同步中…'
              : hasUnsyncedChanges
                ? '确认同步给所有人'
                : status === 'official'
                  ? '更新正式阵容'
                  : '发布正式阵容'}
          </button>
        )}
      </div>
      <p className="lineup-guide">{guideText}</p>
      {message && (
        <p className="lineup-feedback" role="status">
          {message}
        </p>
      )}
      {syncError && (
        <p className="lineup-feedback lineup-feedback--error" role="alert">
          {syncError}
        </p>
      )}
      <TacticalCourt plan={plan} draft={draft} onEdit={handleEdit} currentUserId={currentUserId} canEditAll={isHost} />
      {canPublish && hasUnsyncedChanges && (
        <div className="lineup-confirm" role="status" aria-live="polite">
          <div className="lineup-confirm__copy">
            <strong>阵容已调整，尚未同步</strong>
            <span>确认后，所有已报名球友的页面都会立即显示当前阵容。</span>
          </div>
          <div className="lineup-confirm__actions">
            <button type="button" className="btn" disabled={publishing} onClick={handleDiscard}>
              撤销调整
            </button>
            <button type="button" className="btn primary" disabled={publishing} onClick={() => void handlePublish()}>
              {publishing ? '同步中…' : '确认同步给所有人'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
