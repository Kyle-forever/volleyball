import { POSITIONS, type PositionId, type SkillLevel } from './types';

export interface ProfileGameLike {
  hostId: string | null;
  registrations: readonly { playerId: string }[];
}

export type MyGameRole = 'host' | 'joined';

/** 当前用户在一场球局里的身份；主办人优先，避免自动报名被同时算作“我报名的”。 */
export function myGameRole(game: ProfileGameLike, userId: string): MyGameRole | null {
  if (!userId) return null;
  if (game.hostId === userId) return 'host';
  return game.registrations.some((item) => item.playerId === userId) ? 'joined' : null;
}

export function partitionMyGames<T extends ProfileGameLike>(
  games: readonly T[],
  userId: string,
): { hosted: T[]; joined: T[]; all: T[] } {
  const hosted: T[] = [];
  const joined: T[] = [];
  const all: T[] = [];
  for (const game of games) {
    const role = myGameRole(game, userId);
    if (!role) continue;
    all.push(game);
    if (role === 'host') hosted.push(game);
    else joined.push(game);
  }
  return { hosted, joined, all };
}

const POSITION_IDS = new Set(POSITIONS.map((item) => item.id));

/** 兼容早期资料里的中文水平值，统一成 Planner 使用的 SkillLevel。 */
export function normalizeProfileSkill(raw: unknown): SkillLevel {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (value === 'newbie' || value === '新手') return 'newbie';
  if (value === 'advanced' || value === '熟手') return 'advanced';
  return 'casual';
}

export function normalizeProfilePositions(raw: unknown): PositionId[] {
  if (!Array.isArray(raw)) return [];
  const result: PositionId[] = [];
  for (const value of raw) {
    if (typeof value !== 'string' || !POSITION_IDS.has(value as PositionId)) continue;
    const id = value as PositionId;
    if (!result.includes(id)) result.push(id);
  }
  return result;
}

export function validateNickname(raw: string): string | null {
  const nickname = raw.trim();
  if (!nickname) return '昵称不能为空';
  if ([...nickname].length > 24) return '昵称最多 24 个字符';
  return null;
}

/** 只接受头像/背景图的常见来源，避免把 script:、javascript: 等地址写入资料。 */
export function normalizeProfileMediaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value) || /^data:image\//i.test(value)) return value;
  return null;
}
