import { useEffect, useState } from 'react';
import { formatDayTime } from '../domain/draft';
import { SPORTS } from '../domain/sports';
import {
  INVITE_MESSAGE_MAX,
  diagnoseGame,
  suggestFillCandidates,
  validateInviteMessage,
  type FillGameInput,
  type FillSuggestion,
} from '../domain/smartFill';
import { POSITION_LABELS, SKILL_LABELS, VOLLEYBALL_SIGNUP_POSITIONS, type PositionId } from '../domain/types';
import {
  cancelGameInvite,
  createGameInvite,
  inviteTierLabel,
  listGameInvitesForGame,
  listSmartFillCandidates,
  type GameInvite,
} from '../data/smartFill';
import type { Game, SessionUser } from '../data/games';
import { subscribeRefresh } from '../data/refreshBus';

interface SmartFillModalProps {
  user: SessionUser;
  game: Game;
  games: Game[];
  onClose: () => void;
  onChanged?: () => void;
}

const INVITE_STATUS_LABELS: Record<GameInvite['status'], string> = {
  pending: '等待回复',
  accepted: '已接受',
  declined: '已拒绝',
  expired: '已过期',
  cancelled: '已撤回',
};

function toFillGame(game: Game): FillGameInput {
  return {
    id: game.id,
    sport: game.sport ?? 'volleyball',
    startsAt: game.startsAt,
    status: game.status,
    maxPlayers: game.maxPlayers,
    hostId: game.hostId,
    registrations: game.registrations.map((registration) => ({
      playerId: registration.playerId,
      position: registration.position,
      positions: registration.positions,
      skillLevel: registration.skillLevel,
    })),
  };
}

function positionText(position: PositionId | null): string {
  if (!position) return '位置不限';
  if (position === 'flexible') return '位置灵活';
  return POSITION_LABELS[position];
}

function defaultInviteMessage(game: Game, suggestion: FillSuggestion): string {
  const position = positionText(suggestion.recommendedPosition);
  return `这周 ${formatDayTime(game.startsAt, new Date())} 的「${game.title}」还缺一位${position}，有空来一起打吗？`;
}

export function SmartFillModal({ user, game, games, onClose, onChanged }: SmartFillModalProps) {
  const [suggestions, setSuggestions] = useState<FillSuggestion[]>([]);
  const [invites, setInvites] = useState<GameInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [position, setPosition] = useState<PositionId | null>(null);
  const [message, setMessage] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendError, setSendError] = useState('');
  const [inviteActionId, setInviteActionId] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => subscribeRefresh(() => setVersion((value) => value + 1)), []);

  const fillGame = toFillGame(game);
  const diagnosis = diagnoseGame(fillGame);
  const started = new Date(game.startsAt).getTime() <= Date.now();
  const closed = game.status !== 'open' && game.status !== 'full';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    void Promise.all([listSmartFillCandidates(user, game, games), listGameInvitesForGame(user, game.id)])
      .then(([candidates, nextInvites]) => {
        if (cancelled) return;
        setInvites(nextInvites);
        setSuggestions(suggestFillCandidates({ game: fillGame, candidates }, new Date()));
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : '智能补人加载失败，请稍后重试。');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, game.id, version]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const selected = suggestions.find((item) => item.candidate.id === selectedId) ?? null;

  function startInvite(suggestion: FillSuggestion) {
    setSelectedId(suggestion.candidate.id);
    setPosition(suggestion.recommendedPosition);
    setMessage(defaultInviteMessage(game, suggestion));
    setSendError('');
    setSuccess('');
  }

  async function sendInvite() {
    if (!selected) return;
    const invalid = validateInviteMessage(message);
    if (invalid) {
      setSendError(invalid);
      return;
    }
    setSendingId(selected.candidate.id);
    setSendError('');
    setSuccess('');
    try {
      await createGameInvite(user, {
        game,
        candidate: selected.candidate,
        position,
        tier: selected.tier,
        basis: selected.reasons,
        message,
      });
      setSuccess(`已向 ${selected.candidate.nickname} 发送球局邀请，对方可在私信里接受或拒绝。`);
      setSelectedId(null);
      setMessage('');
      setVersion((value) => value + 1);
      onChanged?.();
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : '发送邀请失败，请稍后重试。');
    } finally {
      setSendingId(null);
    }
  }

  async function cancelInvite(inviteId: string) {
    setInviteActionId(inviteId);
    setInviteError('');
    try {
      await cancelGameInvite(user, inviteId);
      setVersion((value) => value + 1);
      onChanged?.();
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : '撤回邀请失败，请稍后重试。');
    } finally {
      setInviteActionId(null);
    }
  }

  const emptyReason = started
    ? '球局已开始或结束，无法继续补人。'
    : closed
      ? '球局报名已关闭。'
      : diagnosis.missing <= 0
        ? '当前球局已满员，无需补人。'
        : '暂未找到符合条件的球友。候选球友需开启「接收球局邀请」，是好友或同社区球友，且未报名当前球局。';

  return (
    <div
      className="modal-back smart-fill-back"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="smart-fill-modal" role="dialog" aria-modal="true" aria-labelledby="smart-fill-title">
        <header className="smart-fill-head">
          <p className="eyebrow">AI 智能补人</p>
          <h2 id="smart-fill-title">给「{game.title}」找一位合适的球友</h2>
          <p>
            {SPORTS[game.sport ?? 'volleyball'].label} · 已报名 {diagnosis.registered} / {diagnosis.target} 人 ·
            规则匹配 + 可解释推荐，邀请通过私信发送。
          </p>
          <button type="button" className="smart-fill-close" aria-label="关闭智能补人" onClick={onClose}>
            ×
          </button>
        </header>

        {error && (
          <p className="community-error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="profile-success" role="status">
            {success}
          </p>
        )}

        {loading ? (
          <p className="community-loading">正在分析位置缺口和候选球友…</p>
        ) : (
          <>
            {diagnosis.missing > 0 && diagnosis.positionGaps.length > 0 && (
              <div className="smart-fill-gaps">
                <strong>位置缺口</strong>
                {diagnosis.positionGaps.map((gap) => (
                  <span key={gap.position} className="smart-fill-gap">
                    {gap.label} × {gap.count}
                  </span>
                ))}
              </div>
            )}

            <div className="smart-fill-layout">
              <div className="smart-fill-list">
                <h3>推荐球友</h3>
                {suggestions.length === 0 ? (
                  <p className="community-empty">{emptyReason}</p>
                ) : (
                  suggestions.map((suggestion) => {
                    const candidate = suggestion.candidate;
                    const active = selectedId === candidate.id;
                    return (
                      <article key={candidate.id} className={`smart-fill-card${active ? ' is-active' : ''}`}>
                        <div className="smart-fill-card-head">
                          <span className="community-avatar">
                            {candidate.avatarUrl ? (
                              <img src={candidate.avatarUrl} alt="" />
                            ) : (
                              candidate.nickname.trim().slice(0, 1).toUpperCase() || '友'
                            )}
                          </span>
                          <div>
                            <strong>{candidate.nickname}</strong>
                            <span>
                              @{candidate.username} ·{' '}
                              {candidate.skillLevel ? SKILL_LABELS[candidate.skillLevel] : '未填写水平'}
                            </span>
                          </div>
                          <span className={`smart-fill-tier is-${suggestion.tier}`}>{suggestion.tierLabel}</span>
                        </div>
                        <p className="smart-fill-meta">
                          {candidate.relation === 'friend' ? '好友' : '同社区球友'} · 推荐位置：
                          {positionText(suggestion.recommendedPosition)} · 可约时段：
                          {candidate.availabilitySlots.length > 0
                            ? candidate.availabilitySlots.length + ' 个'
                            : '未填写'}
                        </p>
                        {suggestion.reasons.length > 0 && (
                          <ul className="smart-fill-reasons">
                            {suggestion.reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        )}
                        <button
                          type="button"
                          className={`btn${active ? ' ghost' : ' primary'}`}
                          disabled={sendingId !== null}
                          onClick={() => (active ? setSelectedId(null) : startInvite(suggestion))}
                        >
                          {active ? '收起邀请' : sendingId === candidate.id ? '发送中…' : '邀请 TA'}
                        </button>
                      </article>
                    );
                  })
                )}
              </div>

              <aside className="smart-fill-compose">
                <h3>发送邀请</h3>
                {selected ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void sendInvite();
                    }}
                  >
                    <p className="smart-fill-target">邀请对象：{selected.candidate.nickname}</p>
                    <label className="field">
                      推荐位置（可修改）
                      <select
                        value={position ?? ''}
                        onChange={(event) => setPosition((event.target.value || null) as PositionId | null)}
                      >
                        <option value="">位置不限</option>
                        <option value="flexible">位置灵活</option>
                        {VOLLEYBALL_SIGNUP_POSITIONS.map((id) => (
                          <option key={id} value={id}>
                            {POSITION_LABELS[id]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      留言（最多 {INVITE_MESSAGE_MAX} 字）
                      <textarea
                        className="community-textarea"
                        aria-label="邀请留言"
                        rows={4}
                        maxLength={INVITE_MESSAGE_MAX}
                        value={message}
                        onChange={(event) => setMessage(event.target.value)}
                      />
                    </label>
                    {sendError && (
                      <p className="community-error" role="alert">
                        {sendError}
                      </p>
                    )}
                    <button type="submit" className="btn primary" disabled={sendingId !== null}>
                      {sendingId ? '发送中…' : '发送球局邀请'}
                    </button>
                  </form>
                ) : (
                  <p className="community-note">
                    选择左侧球友后，可以修改推荐位置和留言。邀请会以邀请卡片出现在对方私信中，24
                    小时内有效；对方接受后自动报名并可以继续聊天。
                  </p>
                )}
              </aside>
            </div>

            <section className="smart-fill-invites" aria-labelledby="smart-fill-invites-title">
              <h3 id="smart-fill-invites-title">本局已发送的邀请</h3>
              {inviteError && (
                <p className="community-error" role="alert">
                  {inviteError}
                </p>
              )}
              {invites.length === 0 ? (
                <p className="community-note">还没有发送过邀请。</p>
              ) : (
                <ul>
                  {invites.map((invite) => {
                    const expired = invite.status === 'pending' && new Date(invite.expiresAt).getTime() <= Date.now();
                    const status = expired ? 'expired' : invite.status;
                    return (
                      <li key={invite.id} className="smart-fill-invite-row">
                        <span>
                          <strong>{invite.inviteeName}</strong> · {inviteTierLabel(invite.tier)} ·{' '}
                          {positionText(invite.position)}
                        </span>
                        <span className={`invite-card-status is-${status}`}>{INVITE_STATUS_LABELS[status]}</span>
                        {status === 'pending' && (
                          <button
                            type="button"
                            className="community-link"
                            disabled={inviteActionId === invite.id}
                            onClick={() => void cancelInvite(invite.id)}
                          >
                            {inviteActionId === invite.id ? '撤回中…' : '撤回'}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </section>
    </div>
  );
}
