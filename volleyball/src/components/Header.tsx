import type { DataMode, SessionUser } from '../data/games';
import { SPORTS, type SportId } from '../domain/sports';
import { SPORT_COLORS } from '../domain/sportTheme';

interface HeaderProps {
  user: SessionUser | null;
  mode: DataMode;
  sport?: SportId | null;
  onAuth: () => void;
  onSignOut: () => void;
  onSwitchSport?: () => void;
  onHome?: () => void;
}

export function Header({ user, mode, sport, onAuth, onSignOut, onSwitchSport, onHome }: HeaderProps) {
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
        <span className="links">约球 · 球友 · 我的</span>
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
        <div className="avatar" aria-hidden="true">
          {user ? user.name.slice(0, 1) : 'K'}
        </div>
      </div>
    </header>
  );
}
