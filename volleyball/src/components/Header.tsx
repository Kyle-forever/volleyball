import type { DataMode, SessionUser } from '../data/games';
import { SPORTS, type SportId } from '../domain/sports';
import { SPORT_COLORS } from '../domain/sportTheme';

interface HeaderProps {
  user: SessionUser | null;
  mode: DataMode;
  sport?: SportId | null;
  onAuth: () => void;
  onSignOut: () => void;
  onFriends?: () => void;
  onCommunity?: () => void;
  onProfile?: () => void;
  onSwitchSport?: () => void;
  onHome?: () => void;
  friendRequests?: number;
  commentNotifications?: number;
  gameInvites?: number;
}

export function Header({
  user,
  mode,
  sport,
  onAuth,
  onSignOut,
  onFriends,
  onCommunity,
  onProfile,
  onSwitchSport,
  onHome,
  friendRequests = 0,
  commentNotifications = 0,
  gameInvites = 0,
}: HeaderProps) {
  return (
    <header className="top">
      <div>
        {onHome ? (
          <button type="button" className="brand brand-button" onClick={onHome} aria-label="返回选择运动">
            野球<span>局</span>
          </button>
        ) : (
          <div className="brand">
            野球<span>局</span>
          </div>
        )}
        <div className="location">⌖ 北京邮电大学 · 沙河校区</div>
      </div>
      <div className="topright">
        <span className="links">
          约球 ·{' '}
          <button type="button" className="link-button" onClick={onFriends}>
            球友
            {friendRequests > 0 && (
              <span className="link-badge" aria-label={`${friendRequests} 条好友申请`}>
                {friendRequests > 99 ? '99+' : friendRequests}
              </span>
            )}
            {gameInvites > 0 && (
              <span className="link-badge" aria-label={`${gameInvites} 条球局邀请`}>
                {gameInvites > 99 ? '99+' : gameInvites}
              </span>
            )}
          </button>
          {' · '}
          <button type="button" className="link-button" onClick={onCommunity}>
            社区
            {commentNotifications > 0 && (
              <span className="link-badge" aria-label={`${commentNotifications} 条评论消息`}>
                {commentNotifications > 99 ? '99+' : commentNotifications}
              </span>
            )}
          </button>
          {' · '}
          <button type="button" className="link-button" onClick={onProfile}>
            我的
          </button>
        </span>
        <div className="top-actions">
          {sport && (
            <span className="current-sport" aria-label={`当前运动：${SPORTS[sport].label}`}>
              <span className="current-sport__dot" style={{ background: SPORT_COLORS[sport] }} aria-hidden="true" />
              {SPORTS[sport].label}
            </span>
          )}
          {sport && onSwitchSport && (
            <button type="button" className="btn switch-sport" onClick={onSwitchSport}>
              切换运动
            </button>
          )}
          {mode === 'demo' && <span className="mode-badge">本地演示</span>}
          <button type="button" className="btn" onClick={user ? onSignOut : onAuth}>
            {user ? `退出 · ${user.name.slice(0, 6)}` : '账号登录'}
          </button>
          <button
            type="button"
            className="avatar avatar-button"
            aria-label={user ? '打开个人中心' : '登录账号'}
            onClick={onProfile}
          >
            {user?.avatarUrl ? (
              <img className="avatar-img" src={user.avatarUrl} alt="" />
            ) : user ? (
              user.name.slice(0, 1)
            ) : (
              'K'
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
