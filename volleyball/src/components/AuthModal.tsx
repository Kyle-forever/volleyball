import { useState } from 'react';
import { isEmailIdentifier, validateUsername } from '../domain/account';

interface AuthModalProps {
  onClose: () => void;
  onSubmit: (mode: 'signin' | 'signup', username: string, password: string, nickname: string) => Promise<void>;
}

export function AuthModal({ onClose, onSubmit }: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    const identifier = username.trim();
    if (mode === 'signin' && isEmailIdentifier(identifier)) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
        setError('请输入有效的账户名或邮箱');
        return;
      }
    } else {
      const usernameError = validateUsername(identifier);
      if (usernameError) {
        setError(usernameError);
        return;
      }
    }
    if (password.length < 6) {
      setError('密码至少 6 位');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(mode, identifier, password, nickname.trim() || identifier);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-back"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <h2 id="auth-title">{mode === 'signup' ? '创建账号' : '账号登录'}</h2>
        <p>登录后可以发布球局、报名和保存分队方案。</p>
        {mode === 'signup' && (
          <label className="field">
            球友昵称（选填）
            <input
              value={nickname}
              maxLength={24}
              placeholder="默认使用账户名"
              onChange={(event) => setNickname(event.target.value)}
            />
          </label>
        )}
        <label className="field">
          账户名
          <input
            type="text"
            value={username}
            autoComplete="username"
            maxLength={mode === 'signup' ? 20 : undefined}
            placeholder={mode === 'signup' ? '3-20位字母、数字或下划线' : '账户名（老用户可输入邮箱）'}
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
        {mode === 'signup' && <p className="modal-hint">账户名不能重复，注册后不可修改。</p>}
        <label className="field">
          密码
          <input
            type="password"
            value={password}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            placeholder="至少 6 位"
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && void submit()}
          />
        </label>
        <p className="modal-error" aria-live="polite">
          {error}
        </p>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => setMode(mode === 'signup' ? 'signin' : 'signup')}>
            {mode === 'signup' ? '已有账号？去登录' : '注册新账号'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void submit()}>
            {busy ? '处理中…' : mode === 'signup' ? '注册' : '登录'}
          </button>
        </div>
      </section>
    </div>
  );
}
