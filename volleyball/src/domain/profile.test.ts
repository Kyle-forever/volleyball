import { describe, expect, it } from 'vitest';
import {
  myGameRole,
  normalizeProfileMediaUrl,
  normalizeProfilePositions,
  normalizeProfileSkill,
  partitionMyGames,
  validateNickname,
} from './profile';

const games = [
  { id: 'hosted', hostId: 'u1', registrations: [{ playerId: 'u1' }, { playerId: 'u2' }] },
  { id: 'joined', hostId: 'u2', registrations: [{ playerId: 'u2' }, { playerId: 'u1' }] },
  { id: 'other', hostId: 'u2', registrations: [{ playerId: 'u2' }] },
];

describe('个人球局归属', () => {
  it('主办人只归入我发起的，不会同时计入我报名的', () => {
    expect(myGameRole(games[0], 'u1')).toBe('host');
    expect(myGameRole(games[1], 'u1')).toBe('joined');
    expect(myGameRole(games[2], 'u1')).toBeNull();
  });

  it('拆分我的球局并保留传入顺序', () => {
    const result = partitionMyGames(games, 'u1');
    expect(result.hosted.map((game) => game.id)).toEqual(['hosted']);
    expect(result.joined.map((game) => game.id)).toEqual(['joined']);
    expect(result.all.map((game) => game.id)).toEqual(['hosted', 'joined']);
  });

  it('未登录时返回空列表', () => {
    expect(partitionMyGames(games, '').all).toEqual([]);
  });
});

describe('个人资料规范化', () => {
  it('兼容中文和英文水平值，未知值回退为随和', () => {
    expect(normalizeProfileSkill('新手')).toBe('newbie');
    expect(normalizeProfileSkill('熟手')).toBe('advanced');
    expect(normalizeProfileSkill('随和打')).toBe('casual');
    expect(normalizeProfileSkill('unknown')).toBe('casual');
  });

  it('只保留合法且不重复的位置', () => {
    expect(normalizeProfilePositions(['setter', 'setter', 'bad', 'outside'])).toEqual(['setter', 'outside']);
    expect(normalizeProfilePositions('setter')).toEqual([]);
  });

  it('昵称不能为空且最多 24 个字符', () => {
    expect(validateNickname('')).toBe('昵称不能为空');
    expect(validateNickname('一二三四五六七八九十一二三四五六七八九十一二三四五')).toBe('昵称最多 24 个字符');
    expect(validateNickname('球友')).toBeNull();
  });

  it('只接受 http(s) 或图片 data URL 作为头像/背景图', () => {
    expect(normalizeProfileMediaUrl(' https://example.com/a.jpg ')).toBe('https://example.com/a.jpg');
    expect(normalizeProfileMediaUrl('data:image/jpeg;base64,abc')).toBe('data:image/jpeg;base64,abc');
    expect(normalizeProfileMediaUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeProfileMediaUrl('')).toBeNull();
  });
});
