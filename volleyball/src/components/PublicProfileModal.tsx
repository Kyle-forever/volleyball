import { useEffect, useState } from 'react';
import {
  getPublicProfile,
  listFriendships,
  respondFriendRequest,
  sendFriendRequest,
  type CommunityUser,
  type PublicProfile,
} from '../data/community';
import type { SessionUser } from '../data/games';
import { subscribeRefresh } from '../data/refreshBus';
import { friendshipState, type FriendshipState } from '../domain/community';
import { POSITION_LABELS, SKILL_LABELS } from '../domain/types';

interface PublicProfileModalProps {
  viewer: SessionUser;
  target: CommunityUser;
  onClose: () => void;
  onMessage?: () => void;
  canMessage?: boolean;
  onFriendshipChanged?: () => void;
}

function initialsOf(name: string): string {
  return name.trim().slice(0, 1).toUpperCase() || '友';
}

export function PublicProfileModal({
  viewer,
  target,
  onClose,
  onMessage,
  canMessage = true,
  onFriendshipChanged,
}: PublicProfileModalProps) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [friendState, setFriendState] = useState<FriendshipState | 'self' | 'loading'>('loading');
  const [friendshipId, setFriendshipId] = useState<string | null>(null);
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendError, setFriendError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);

  useEffect(
    () =>
      subscribeRefresh(() => {
        setRefreshVersion((value) => value + 1);
      }),
    [],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setProfile(null);
    setFriendState('loading');
    setFriendshipId(null);
    setFriendError('');
    void Promise.all([getPublicProfile(viewer, target.id), listFriendships(viewer).catch(() => null)])
      .then(([next, friendships]) => {
        if (cancelled) return;
        setProfile(next);
        if (viewer.id === target.id) {
          setFriendState('self');
          return;
        }
        if (!friendships) {
          setFriendState('none');
          return;
        }
        const edges = [...friendships.friends, ...friendships.incoming, ...friendships.outgoing];
        setFriendState(friendshipState(viewer.id, target.id, edges));
        setFriendshipId(friendships.incoming.find((link) => link.user.id === target.id)?.id ?? null);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '球友主页加载失败，请稍后重试。');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewer, target.id, refreshVersion]);

  const user = profile?.user ?? target;
  const allowMessage = Boolean(onMessage) && (canMessage || friendState === 'friends');

  async function handleFriendAction() {
    if (friendBusy || (friendState !== 'none' && friendState !== 'incoming')) return;
    setFriendBusy(true);
    setFriendError('');
    try {
      if (friendState === 'incoming' && friendshipId) {
        await respondFriendRequest(viewer, friendshipId, true);
      } else {
        await sendFriendRequest(viewer, target.id);
      }
      setFriendState('friends');
      setFriendshipId(null);
      onFriendshipChanged?.();
    } catch (cause) {
      setFriendError(cause instanceof Error ? cause.message : '好友操作失败，请稍后重试。');
    } finally {
      setFriendBusy(false);
    }
  }

  const friendLabel =
    friendState === 'friends'
      ? '已是好友'
      : friendState === 'outgoing'
        ? '申请已发送'
        : friendState === 'incoming'
          ? '通过好友申请'
          : friendState === 'none'
            ? '加好友'
            : '';
  const friendDisabled = friendBusy || friendState === 'friends' || friendState === 'outgoing';

  return (
    <div
      className="modal-back public-profile-back"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="public-profile-modal" role="dialog" aria-modal="true" aria-label={`${user.nickname} 的主页`}>
        <button type="button" className="community-close" aria-label="关闭球友主页" onClick={onClose}>
          ×
        </button>
        <div className="public-profile-cover">{profile?.coverUrl ? <img src={profile.coverUrl} alt="" /> : null}</div>
        <div className="public-profile-body">
          <div className="public-profile-identity">
            <span className="public-profile-avatar">
              {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initialsOf(user.nickname)}
            </span>
            <div>
              <h2>{user.nickname}</h2>
              <p>@{user.username}</p>
            </div>
            {(allowMessage || friendLabel) && friendState !== 'self' && (
              <div className="public-profile-actions">
                {allowMessage && (
                  <button type="button" className="btn primary public-profile-message" onClick={onMessage}>
                    发私信
                  </button>
                )}
                {friendLabel && (
                  <button
                    type="button"
                    className={`btn ${friendState === 'none' || friendState === 'incoming' ? 'primary' : 'ghost'} public-profile-friend`}
                    disabled={friendDisabled}
                    onClick={() => void handleFriendAction()}
                  >
                    {friendBusy ? '处理中…' : friendLabel}
                  </button>
                )}
              </div>
            )}
          </div>
          {friendError && <p className="community-error">{friendError}</p>}

          {loading ? (
            <p className="community-loading">正在加载球友主页…</p>
          ) : error ? (
            <div className="community-error-block">
              <p className="community-error">{error}</p>
              <button type="button" className="btn ghost" onClick={onClose}>
                关闭
              </button>
            </div>
          ) : profile ? (
            <>
              <div className="public-profile-tags">
                <span className="community-tag">{SKILL_LABELS[profile.skillLevel]}</span>
                {profile.acceptsGameInvites && <span className="community-tag">可接球局邀请</span>}
                {profile.preferredPositions.length > 0 ? (
                  profile.preferredPositions.map((position) => (
                    <span key={position} className="community-state">
                      {POSITION_LABELS[position]}
                    </span>
                  ))
                ) : (
                  <span className="community-state">暂未填写偏好位置</span>
                )}
              </div>
              <dl className="public-profile-stats">
                <div>
                  <dt>发起球局</dt>
                  <dd>{profile.hostedGames}</dd>
                </div>
                <div>
                  <dt>参与球局</dt>
                  <dd>{profile.joinedGames}</dd>
                </div>
                <div>
                  <dt>社区发帖</dt>
                  <dd>{profile.forumPosts}</dd>
                </div>
              </dl>
              <p className="public-profile-note">这里只展示公开资料，可约时段等设置仅本人在个人中心可见。</p>
            </>
          ) : null}
        </div>
      </section>
    </div>
  );
}
