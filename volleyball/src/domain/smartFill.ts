import { dateSlotKey, formatAvailabilitySlot, normalizeAvailabilitySlots, type AvailabilitySlot } from './availability';
import type { SportId } from './sports';
import type { PositionId, SkillLevel } from './types';
import { POSITION_LABELS, SKILL_LABELS } from './types';

export type FillTier = 'high' | 'good' | 'consider';
export type FillRelation = 'friend' | 'community';
export type InviteDeclineReason = 'busy' | 'location' | 'level' | 'not_interested' | 'other';

export const FILL_TIER_LABELS: Record<FillTier, string> = {
  high: '高匹配',
  good: '较高匹配',
  consider: '可考虑',
};

export const INVITE_TTL_HOURS = 24;
export const INVITE_MESSAGE_MAX = 200;
export const INVITE_DECLINE_REASONS: InviteDeclineReason[] = ['busy', 'location', 'level', 'not_interested', 'other'];
export const INVITE_DECLINE_LABELS: Record<InviteDeclineReason, string> = {
  busy: '时间不合适',
  location: '距离太远',
  level: '水平/强度不匹配',
  not_interested: '暂时不想打',
  other: '其他原因',
};

const VOLLEYBALL_POSITIONS: PositionId[] = ['receiver', 'outside', 'middle', 'setter', 'libero', 'opposite'];
const VOLLEYBALL_PRIORITY: PositionId[] = ['setter', 'libero', 'receiver', 'outside', 'middle', 'opposite'];
const VALID_POSITION_SET = new Set<string>([...VOLLEYBALL_POSITIONS, 'flexible']);

export interface FillGameRegistration {
  playerId: string;
  position?: PositionId | null;
  positions?: PositionId[];
  skillLevel?: SkillLevel;
}

export interface FillGameInput {
  id: string;
  sport?: SportId;
  startsAt: string;
  status: string;
  maxPlayers: number;
  hostId: string | null;
  registrations: FillGameRegistration[];
}

export interface FillCandidate {
  id: string;
  username: string;
  nickname: string;
  avatarUrl: string | null;
  skillLevel: SkillLevel | null;
  preferredPositions: PositionId[];
  availabilitySlots: AvailabilitySlot[];
  acceptsGameInvites: boolean;
  relation: FillRelation;
  pastActivityStarts: string[];
}

export interface PositionGap {
  position: PositionId;
  count: number;
  label: string;
}

export interface GameDiagnosis {
  registered: number;
  target: number;
  missing: number;
  positionGaps: PositionGap[];
}

export interface FillSuggestion {
  candidate: FillCandidate;
  score: number;
  tier: FillTier;
  tierLabel: string;
  recommendedPosition: PositionId | null;
  reasons: string[];
  relation: FillRelation;
}

export interface SmartFillInput {
  game: FillGameInput;
  candidates: FillCandidate[];
}

function registrationPositions(registration: FillGameRegistration): PositionId[] {
  const source = registration.positions?.length
    ? registration.positions
    : registration.position
      ? [registration.position]
      : [];
  return Array.from(new Set(source.filter((position): position is PositionId => VALID_POSITION_SET.has(position))));
}

function matchSlots(registrations: PositionId[][], slots: PositionId[]): Set<number> {
  const owner = new Array<number | undefined>(slots.length);
  const matched = new Set<number>();
  const tryAssign = (registrationIndex: number, seen: Set<number>): boolean => {
    const choices = registrations[registrationIndex].includes('flexible')
      ? VOLLEYBALL_POSITIONS
      : registrations[registrationIndex];
    for (const position of choices) {
      for (let slotIndex = 0; slotIndex < slots.length; slotIndex += 1) {
        if (slots[slotIndex] !== position || seen.has(slotIndex)) continue;
        seen.add(slotIndex);
        const previous = owner[slotIndex];
        if (previous === undefined || tryAssign(previous, seen)) {
          owner[slotIndex] = registrationIndex;
          matched.add(slotIndex);
          return true;
        }
      }
    }
    return false;
  };
  for (let index = 0; index < registrations.length; index += 1) {
    tryAssign(index, new Set());
  }
  return matched;
}

/** 按当前人数计算缺口；排球位置缺口与现有可行性估算使用同一套优先顺序。 */
export function diagnoseGame(game: FillGameInput): GameDiagnosis {
  const registered = game.registrations.length;
  const target = Math.max(1, game.maxPlayers);
  const missing = Math.max(0, target - registered);
  const sport = game.sport ?? 'volleyball';
  if (sport !== 'volleyball') {
    return { registered, target, missing, positionGaps: [] };
  }
  // 智能补人需要按满员目标补齐所有位置，因此重复位置序列直到覆盖目标人数。
  const cycles = Math.max(1, Math.ceil(target / VOLLEYBALL_PRIORITY.length));
  const slots = Array.from({ length: cycles }, () => VOLLEYBALL_PRIORITY)
    .flat()
    .slice(0, target);
  const registrations = game.registrations.map(registrationPositions);
  const matched = matchSlots(registrations, slots);
  const counts = new Map<PositionId, number>();
  slots.forEach((position, index) => {
    if (!matched.has(index)) counts.set(position, (counts.get(position) ?? 0) + 1);
  });
  const positionGaps = VOLLEYBALL_PRIORITY.filter((position) => (counts.get(position) ?? 0) > 0).map((position) => ({
    position,
    count: counts.get(position) ?? 0,
    label: POSITION_LABELS[position],
  }));
  return { registered, target, missing, positionGaps };
}

function sameActivitySlot(candidate: FillCandidate, gameStartsAt: string): boolean {
  const key = dateSlotKey(gameStartsAt);
  if (!key) return false;
  return candidate.pastActivityStarts.some((value) => dateSlotKey(value) === key);
}

function scoreCandidate(
  game: FillGameInput,
  diagnosis: GameDiagnosis,
  candidate: FillCandidate,
): Omit<FillSuggestion, 'candidate' | 'relation'> {
  const reasons: string[] = [];
  let score = 0;
  let recommendedPosition: PositionId | null = null;
  const positions = candidate.preferredPositions.filter((position) => VALID_POSITION_SET.has(position));
  const gapPositions = diagnosis.positionGaps.map((gap) => gap.position);

  if (positions.includes('flexible')) {
    score += 14;
    reasons.push('位置：位置灵活，可以配合当前阵容');
  } else {
    const matchingGaps = gapPositions.filter((position) => positions.includes(position));
    if (matchingGaps.length > 0) {
      recommendedPosition = matchingGaps[0];
      score += 35 + (matchingGaps.length > 1 ? 6 : 0);
      const gap = diagnosis.positionGaps.find((item) => item.position === recommendedPosition);
      reasons.push(`位置：可补${POSITION_LABELS[recommendedPosition]}（当前缺 ${gap?.count ?? 1} 人）`);
    }
  }

  const startKey = dateSlotKey(game.startsAt);
  const normalizedSlots = normalizeAvailabilitySlots(candidate.availabilitySlots);
  if (startKey && normalizedSlots.includes(startKey)) {
    score += 25;
    reasons.push(`时段：${formatAvailabilitySlot(startKey)}已标记可约`);
  } else if (sameActivitySlot(candidate, game.startsAt)) {
    score += 8;
    reasons.push('时段：通常活跃在这个时段（历史参考，不等同于明确有空）');
  }

  if (candidate.relation === 'friend') {
    score += 20;
    reasons.push('关系：好友优先');
  } else {
    score += 6;
    reasons.push('关系：同运动社区球友');
  }

  if (candidate.skillLevel) {
    const counts = { newbie: 0, casual: 0, advanced: 0 };
    let known = 0;
    for (const registration of game.registrations) {
      if (registration.skillLevel) {
        counts[registration.skillLevel] += 1;
        known += 1;
      }
    }
    if (known > 0 && candidate.skillLevel === 'advanced' && counts.advanced === 0) {
      score += 12;
      reasons.push('水平：熟手，可补强当前配置');
    } else if (known > 0 && candidate.skillLevel === 'newbie' && counts.newbie === 0) {
      score += 8;
      reasons.push('水平：新手，适合当前配置');
    } else {
      score += 6;
      reasons.push(`水平：${SKILL_LABELS[candidate.skillLevel]}`);
    }
  }

  if (reasons.length === 0) reasons.push('基础资料与当前球局同运动');

  const tier: FillTier = score >= 70 ? 'high' : score >= 45 ? 'good' : 'consider';
  return {
    score,
    tier,
    tierLabel: FILL_TIER_LABELS[tier],
    recommendedPosition,
    reasons,
  };
}

/** 仅推荐已开启接邀请、属于好友或同运动社区、且未报名/未开局的球友。 */
export function suggestFillCandidates(input: SmartFillInput, now: Date = new Date()): FillSuggestion[] {
  const { game, candidates } = input;
  if ((game.sport ?? 'volleyball') !== 'volleyball' || game.status !== 'open') return [];
  const startsAt = new Date(game.startsAt);
  if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() <= now.getTime()) return [];
  const diagnosis = diagnoseGame(game);
  if (diagnosis.missing <= 0) return [];
  const occupied = new Set<string>([
    ...(game.hostId ? [game.hostId] : []),
    ...game.registrations.map((item) => item.playerId),
  ]);
  return candidates
    .filter((candidate) => candidate.acceptsGameInvites && !occupied.has(candidate.id))
    .map((candidate) => ({
      candidate,
      relation: candidate.relation,
      ...scoreCandidate(game, diagnosis, candidate),
    }))
    .sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      if (a.relation !== b.relation) return a.relation === 'friend' ? -1 : 1;
      return a.candidate.nickname.localeCompare(b.candidate.nickname, 'zh-CN');
    });
}

/** 预留多运动：返回合法位置；当前仅排球位置合法，其余为 null。 */
export function normalizeInvitePosition(value: unknown): PositionId | null {
  if (typeof value !== 'string') return null;
  return VALID_POSITION_SET.has(value) ? (value as PositionId) : null;
}

export function normalizeDeclineReason(value: unknown): InviteDeclineReason | null {
  if (value === null || value === undefined || value === '') return null;
  return typeof value === 'string' && value in INVITE_DECLINE_LABELS ? (value as InviteDeclineReason) : 'other';
}

export function validateInviteMessage(message: string): string | null {
  if (message.length > INVITE_MESSAGE_MAX) return `邀请留言不能超过 ${INVITE_MESSAGE_MAX} 个字`;
  return null;
}
