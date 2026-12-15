export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;

const USERNAME_PATTERN = /^[A-Za-z0-9_]+$/;
const SYNTHETIC_EMAIL_DOMAIN = 'kyle-forever.github.io';

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/** 返回账户名校验错误；合法时返回 null。登录页的历史邮箱账号由 UI 另行判断。 */
export function validateUsername(raw: string): string | null {
  const username = raw.trim();
  if (username.length < USERNAME_MIN_LENGTH || username.length > USERNAME_MAX_LENGTH) {
    return `账户名需为 ${USERNAME_MIN_LENGTH}-${USERNAME_MAX_LENGTH} 位字母、数字或下划线`;
  }
  if (!USERNAME_PATTERN.test(username)) {
    return '账户名只能包含字母、数字或下划线';
  }
  return null;
}

/**
 * Supabase Auth 的密码登录仍以邮箱为内部身份。
 * 把账户名映射到固定域名下的内部邮箱，账户名不区分大小写，
 * 因此 auth.users 的邮箱唯一性同时保证了账户名唯一。
 */
export function usernameToEmail(username: string): string {
  return `${normalizeUsername(username)}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function isEmailIdentifier(identifier: string): boolean {
  return identifier.includes('@');
}

export function usernameFromEmail(email: string | null | undefined): string {
  const local = (email ?? '').split('@')[0] ?? '';
  return local || '球友';
}
