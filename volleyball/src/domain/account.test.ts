import { describe, expect, it } from 'vitest';
import {
  isEmailIdentifier,
  normalizeUsername,
  usernameFromEmail,
  usernameToEmail,
  validateUsername,
} from './account';

describe('账户名规则', () => {
  it('账户名校验忽略首尾空格，并限制为 3-20 位字母、数字、下划线', () => {
    expect(validateUsername('  Player_01  ')).toBeNull();
    expect(validateUsername('ab')).toContain('3-20');
    expect(validateUsername('a'.repeat(21))).toContain('3-20');
    expect(validateUsername('球友')).toContain('字母、数字或下划线');
    expect(validateUsername('player@example.com')).toContain('字母、数字或下划线');
  });

  it('账户名转内部邮箱时统一小写，保证大小写不同的同一账户名冲突', () => {
    expect(normalizeUsername('  Player_01 ')).toBe('player_01');
    expect(usernameToEmail('Player_01')).toBe('player_01@kyle-forever.github.io');
    expect(usernameToEmail('PLAYER_01')).toBe(usernameToEmail('player_01'));
  });

  it('区分账户名与历史邮箱登录标识', () => {
    expect(isEmailIdentifier('old@example.com')).toBe(true);
    expect(isEmailIdentifier('Player_01')).toBe(false);
    expect(usernameFromEmail('old@example.com')).toBe('old');
    expect(usernameFromEmail(null)).toBe('球友');
  });
});
