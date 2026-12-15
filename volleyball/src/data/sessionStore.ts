import type { SessionState } from '../domain/session';

/**
 * 执行记录的本地持久化。
 *
 * 初赛阶段只有一台设备演示，所以签到与轮换进度存在 localStorage：
 * 刷新页面不丢，关掉浏览器也不影响已经发布的球局。
 * 后续做多端协同时，把这一层换成 Supabase 的 game_sessions 表即可，领域层不用改。
 */

const KEY_PREFIX = 'yqj-session-v1:';

function isSession(value: unknown): value is SessionState {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<SessionState>;
  return (
    typeof candidate.gameId === 'string' &&
    typeof candidate.planSignature === 'string' &&
    (candidate.status === 'checkin' || candidate.status === 'running' || candidate.status === 'finished') &&
    typeof candidate.attendance === 'object' &&
    candidate.attendance !== null &&
    Array.isArray(candidate.rounds)
  );
}

export function loadSession(gameId: string): SessionState | null {
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${gameId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isSession(parsed) && parsed.gameId === gameId ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSession(session: SessionState): void {
  try {
    localStorage.setItem(`${KEY_PREFIX}${session.gameId}`, JSON.stringify(session));
  } catch {
    /* 本地存储被禁用时只影响刷新后的记忆 */
  }
}

export function clearSession(gameId: string): void {
  try {
    localStorage.removeItem(`${KEY_PREFIX}${gameId}`);
  } catch {
    /* 同上 */
  }
}
