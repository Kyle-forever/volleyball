import { useState } from 'react';
import { formatDayTime } from '../domain/draft';
import { INVITE_DECLINE_LABELS, INVITE_DECLINE_REASONS, type InviteDeclineReason } from '../domain/smartFill';
import { POSITION_LABELS } from '../domain/types';
import { inviteTierLabel, respondGameInvite, type GameInvite } from '../data/smartFill';
import type { SessionUser } from '../data/games';

interface InviteMessageCardProps {
  user: SessionUser;
  invite: GameInvite;
  note?: string;
  onChanged: () => void;
  onAccepted?: () => void;
}

const STATUS_LABELS: Record<GameInvite['status'], string> = {
  pending: '等待回复',
  accepted: '已接受，已报名球局',
  declined: '已拒绝',
  expired: '邀请已过期',
  cancelled: '邀请已撤回',
};

export function InviteMessageCard({ user, invite, note, onChanged, onAccepted }: InviteMessageCardProps) {
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<InviteDeclineReason>('busy');
  const [error, setError] = useState('');
  const incoming = invite.inviteeId === user.id;
  const expired = invite.status === 'pending' && new Date(invite.expiresAt).getTime() <= Date.now();
  const status = expired ? 'expired' : invite.status;
  const canRespond = incoming && status === 'pending';
  const gameTime = formatDayTime(invite.gameStartsAt, new Date());
  const positionLabel = invite.position
    ? invite.position === 'flexible'
      ? '位置灵活'
      : POSITION_LABELS[invite.position]
    : '位置不限';
  const statusText =
    status === 'declined' && invite.declineReason
      ? `${STATUS_LABELS.declined} · ${INVITE_DECLINE_LABELS[invite.declineReason]}`
      : STATUS_LABELS[status];

  async function respond(accept: boolean, declineReason?: InviteDeclineReason | null) {
    setBusy(true);
    setError('');
    try {
      await respondGameInvite(user, invite.id, accept, declineReason ?? null);
      if (accept) onAccepted?.();
      await Promise.resolve(onChanged());
      setDeclining(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '邀请处理失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`invite-card${canRespond ? ' is-actionable' : ''}`}>
      <div className="invite-card-head">
        <div>
          <span className="invite-card-eyebrow">
            {incoming ? `${invite.hostName} 的球局邀请` : `你邀请 ${invite.inviteeName} 加入球局`}
          </span>
          <strong>{invite.gameTitle}</strong>
        </div>
        <span className={`invite-card-status is-${status}`}>{statusText}</span>
      </div>
      <p className="invite-card-meta">
        {gameTime} · {invite.gameVenue} · 推荐位置：{positionLabel} · {inviteTierLabel(invite.tier)}
      </p>
      {invite.basis.length > 0 && (
        <ul className="invite-card-reasons">
          {invite.basis.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {note && <p className="invite-card-note">“{note}”</p>}
      {canRespond && !declining && (
        <div className="invite-card-actions">
          <button type="button" className="btn primary" disabled={busy} onClick={() => void respond(true)}>
            {busy ? '处理中…' : '接受并报名'}
          </button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setDeclining(true)}>
            拒绝
          </button>
        </div>
      )}
      {canRespond && declining && (
        <div className="invite-card-decline">
          <label>
            拒绝原因（可选）
            <select value={reason} onChange={(event) => setReason(event.target.value as InviteDeclineReason)}>
              {INVITE_DECLINE_REASONS.map((item) => (
                <option key={item} value={item}>
                  {INVITE_DECLINE_LABELS[item]}
                </option>
              ))}
            </select>
          </label>
          <div className="invite-card-actions">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void respond(false, reason)}>
              {busy ? '处理中…' : '确认拒绝'}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => setDeclining(false)}>
              取消
            </button>
          </div>
        </div>
      )}
      {status === 'pending' && !incoming && <p className="invite-card-hint">邀请已发送到对方私信，等待回复。</p>}
      {status === 'accepted' && incoming && <p className="invite-card-hint">你已接受邀请并报名，可以继续聊天。</p>}
      {error && (
        <p className="community-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
