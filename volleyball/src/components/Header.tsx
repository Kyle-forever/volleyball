import type { DataMode, SessionUser } from '../data/games';

interface HeaderProps {
  user: SessionUser | null;
  mode: DataMode;
  onAuth: () => void;
  onSignOut: () => void;
}

export function Header({ user, mode, onAuth, onSignOut }: HeaderProps) {
  return (
    <header className="top">
      <div>
        <div className="brand">
          野球<span>局</span>
        </div>
        <div className="location">⌖ 北京邮电大学 · 沙河校区</div>
      </div>
      <div className="topright">
        <span className="links">约球 · 球友 · 我的</span>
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
