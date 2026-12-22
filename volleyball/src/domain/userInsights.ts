import { availabilitySummary, dateSlotKey, normalizeAvailabilitySlots, type AvailabilitySlot } from './availability';
import { diagnoseGame, type FillGameInput } from './smartFill';
import { SPORT_ORDER } from './sportTheme';
import { SPORTS, type SportId } from './sports';
import { POSITION_LABELS, SKILL_LABELS, type PositionId, type SkillLevel } from './types';

const DAY_MS = 86_400_000;
const RECOMMEND_WINDOW_DAYS = 14;
const POSITION_IDS = new Set<string>(Object.keys(POSITION_LABELS));

export interface InsightRegistration {
  playerId: string;
  name?: string;
  position?: PositionId | null;
  positions?: readonly PositionId[];
  skillLevel?: SkillLevel;
}

export interface InsightGame {
  id: string;
  title?: string;
  sport?: SportId;
  venue?: string;
  startsAt: string;
  status: string;
  maxPlayers: number;
  hostId: string | null;
  registrations: readonly InsightRegistration[];
}

export interface InsightProfile {
  preferredPositions: readonly PositionId[];
  skillLevel: SkillLevel;
  availabilitySlots: readonly AvailabilitySlot[];
}

export interface UserInsightSport {
  sport: SportId;
  label: string;
  count: number;
}

export interface UserInsightPosition {
  position: PositionId;
  label: string;
  count: number;
  source: 'profile' | 'records';
}

export interface UserInsightCoPlayer {
  userId: string;
  name: string;
  count: number;
}

export interface ParticipationInsight {
  total: number;
  past: number;
  upcoming: number;
  last30Days: number;
  frequencyLabel: string;
}

export interface UserInsights {
  commonSports: UserInsightSport[];
  positions: UserInsightPosition[];
  declaredAvailability: AvailabilitySlot[];
  inferredAvailability: AvailabilitySlot[];
  availability: AvailabilitySlot[];
  availabilitySource: 'declared' | 'inferred' | 'none';
  availabilityLabel: string;
  participation: ParticipationInsight;
  coPlayers: UserInsightCoPlayer[];
  skillLevel: SkillLevel;
  skillLabel: string;
  primarySport: SportId;
}

export interface GameRecommendation {
  gameId: string;
  gameTitle: string;
  sport: SportId;
  sportLabel: string;
  startsAt: string;
  venue?: string;
  headline: string;
  reason: string;
  reasons: string[];
  score: number;
  position: PositionId | null;
  timeMatch: 'declared' | 'history' | null;
  coPlayers: string[];
}

export interface BuildUserInsightsInput {
  profile: InsightProfile;
  games: readonly InsightGame[];
  userId: string;
  now?: Date;
}

export interface RecommendGameInput {
  profile: InsightProfile;
  games: readonly InsightGame[];
  userId: string;
  dismissedIds?: readonly string[];
  now?: Date;
}

function parseStart(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isParticipant(game: InsightGame, userId: string): boolean {
  return game.hostId === userId || game.registrations.some((registration) => registration.playerId === userId);
}

function normalizePositions(input: readonly PositionId[]): PositionId[] {
  return Array.from(new Set(input.filter((position): position is PositionId => POSITION_IDS.has(position))));
}

function registrationPositions(registration: InsightRegistration): PositionId[] {
  const source = registration.positions?.length
    ? registration.positions
    : registration.position
      ? [registration.position]
      : [];
  return normalizePositions(source);
}

function sameLocalDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function relativeDayLabel(start: Date, now: Date): string {
  if (sameLocalDay(start, now)) return '今天';
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameLocalDay(start, tomorrow)) return '明天';
  return `${start.getMonth() + 1}月${start.getDate()}日`;
}

/** 从个人资料和报名记录里整理出系统当前“了解”的用户画像。 */
export function buildUserInsights({ profile, games, userId, now = new Date() }: BuildUserInsightsInput): UserInsights {
  const nowMs = now.getTime();
  const validGames = games.filter((game) => game.status !== 'cancelled' && isParticipant(game, userId));
  const participated = validGames.filter((game) => parseStart(game.startsAt) !== null);

  const sportCounts = new Map<SportId, number>();
  for (const game of participated) {
    const sport = game.sport ?? 'volleyball';
    sportCounts.set(sport, (sportCounts.get(sport) ?? 0) + 1);
  }
  const commonSports: UserInsightSport[] = Array.from(sportCounts.entries())
    .map(([sport, count]) => ({ sport, label: SPORTS[sport].label, count }))
    .sort(
      (left, right) => right.count - left.count || SPORT_ORDER.indexOf(left.sport) - SPORT_ORDER.indexOf(right.sport),
    );

  const profilePositions = normalizePositions(profile.preferredPositions);
  const positionCounts = new Map<PositionId, number>();
  for (const game of participated) {
    const registration = game.registrations.find((item) => item.playerId === userId);
    if (!registration) continue;
    for (const position of registrationPositions(registration)) {
      positionCounts.set(position, (positionCounts.get(position) ?? 0) + 1);
    }
  }
  const positions: UserInsightPosition[] = [];
  for (const position of profilePositions) {
    positions.push({
      position,
      label: POSITION_LABELS[position],
      count: positionCounts.get(position) ?? 0,
      source: 'profile',
    });
  }
  const historyPositions = Array.from(positionCounts.entries()).sort(
    (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
  );
  for (const [position, count] of historyPositions) {
    if (positions.some((item) => item.position === position)) continue;
    positions.push({ position, label: POSITION_LABELS[position], count, source: 'records' });
  }
  positions.splice(4);

  const declaredAvailability = normalizeAvailabilitySlots(profile.availabilitySlots);
  const observedCounts = new Map<AvailabilitySlot, number>();
  for (const game of participated) {
    const slot = dateSlotKey(game.startsAt);
    if (slot) observedCounts.set(slot, (observedCounts.get(slot) ?? 0) + 1);
  }
  const inferredAvailability = normalizeAvailabilitySlots(Array.from(observedCounts.keys())).sort(
    (left, right) => (observedCounts.get(right) ?? 0) - (observedCounts.get(left) ?? 0),
  );
  const availability = declaredAvailability.length > 0 ? declaredAvailability : inferredAvailability;
  const availabilitySource: UserInsights['availabilitySource'] =
    declaredAvailability.length > 0 ? 'declared' : inferredAvailability.length > 0 ? 'inferred' : 'none';
  const availabilityLabel =
    availabilitySource === 'none'
      ? '尚未设置空闲时段'
      : `${availabilitySummary(availability)}${availabilitySource === 'inferred' ? '（根据历史参与推断）' : ''}`;

  const past = participated.filter((game) => (parseStart(game.startsAt)?.getTime() ?? nowMs + 1) <= nowMs);
  const upcoming = participated.filter((game) => (parseStart(game.startsAt)?.getTime() ?? 0) > nowMs);
  const last30Days = past.filter((game) => {
    const start = parseStart(game.startsAt);
    return start !== null && nowMs - start.getTime() <= 30 * DAY_MS;
  }).length;
  const frequencyLabel =
    past.length === 0
      ? upcoming.length > 0
        ? '刚开始参与'
        : '暂无参与记录'
      : last30Days >= 4
        ? '高频参与'
        : last30Days >= 2
          ? '保持活跃'
          : '偶尔参与';

  const coPlayerMap = new Map<string, UserInsightCoPlayer>();
  for (const game of past) {
    const seen = new Set<string>();
    for (const registration of game.registrations) {
      if (!registration.playerId || registration.playerId === userId || seen.has(registration.playerId)) {
        continue;
      }
      seen.add(registration.playerId);
      const name = registration.name?.trim() || '球友';
      const existing = coPlayerMap.get(registration.playerId);
      if (existing) {
        existing.count += 1;
        existing.name = name;
      } else {
        coPlayerMap.set(registration.playerId, {
          userId: registration.playerId,
          name,
          count: 1,
        });
      }
    }
  }
  const coPlayers = Array.from(coPlayerMap.values())
    .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name, 'zh-CN'))
    .slice(0, 5);

  const skillLevel = profile.skillLevel in SKILL_LABELS ? profile.skillLevel : 'casual';

  return {
    commonSports,
    positions,
    declaredAvailability,
    inferredAvailability,
    availability,
    availabilitySource,
    availabilityLabel,
    participation: {
      total: participated.length,
      past: past.length,
      upcoming: upcoming.length,
      last30Days,
      frequencyLabel,
    },
    coPlayers,
    skillLevel,
    skillLabel: SKILL_LABELS[skillLevel],
    primarySport: commonSports[0]?.sport ?? 'volleyball',
  };
}

/**
 * 根据用户画像从未来、未满员、未报名的球局中选出最合适的一场。
 * 如果用户已经设置了空闲时段，只在空闲时段内推荐；否则用历史参与时段作为弱参考。
 */
export function recommendGameForUser({
  profile,
  games,
  userId,
  dismissedIds = [],
  now = new Date(),
}: RecommendGameInput): GameRecommendation | null {
  const insights = buildUserInsights({ profile, games, userId, now });
  const nowMs = now.getTime();
  const dismissed = new Set(dismissedIds);
  const participatedIds = new Set(games.filter((game) => isParticipant(game, userId)).map((game) => game.id));
  const declaredAvailability = new Set(insights.declaredAvailability);
  const inferredAvailability = new Set(insights.inferredAvailability);
  const profilePositions = normalizePositions(profile.preferredPositions);
  const strengthPositions =
    profilePositions.length > 0 ? profilePositions : insights.positions.map((item) => item.position);
  const frequentCoPlayers = new Map(
    insights.coPlayers.filter((item) => item.count >= 2).map((item) => [item.userId, item.name]),
  );

  let best: GameRecommendation | null = null;
  for (const game of games) {
    if (dismissed.has(game.id) || participatedIds.has(game.id)) continue;
    if (game.status !== 'open') continue;
    if (game.registrations.length >= game.maxPlayers) continue;
    const start = parseStart(game.startsAt);
    if (!start) continue;
    if (start.getTime() <= nowMs) continue;
    if (start.getTime() - nowMs > RECOMMEND_WINDOW_DAYS * DAY_MS) continue;
    const sport = game.sport ?? 'volleyball';
    if (sport !== insights.primarySport) continue;

    let matchedPosition: PositionId | null = null;
    if (sport === 'volleyball' && strengthPositions.length > 0) {
      const fillGame: FillGameInput = {
        id: game.id,
        sport,
        startsAt: game.startsAt,
        status: game.status,
        maxPlayers: game.maxPlayers,
        hostId: game.hostId,
        registrations: game.registrations.map((registration) => ({
          playerId: registration.playerId,
          position: registration.position ?? null,
          positions: registration.positions ? [...registration.positions] : undefined,
          skillLevel: registration.skillLevel,
        })),
      };
      const gapPositions = diagnoseGame(fillGame).positionGaps.map((item) => item.position);
      matchedPosition =
        strengthPositions.find((position) => position !== 'flexible' && gapPositions.includes(position)) ?? null;
    }

    const slot = dateSlotKey(game.startsAt);
    let timeMatch: GameRecommendation['timeMatch'] = null;
    if (declaredAvailability.size > 0) {
      if (!slot || !declaredAvailability.has(slot)) continue;
      timeMatch = 'declared';
    } else if (slot && inferredAvailability.has(slot)) {
      timeMatch = 'history';
    }

    const registeredIds = new Set<string>([
      ...(game.hostId ? [game.hostId] : []),
      ...game.registrations.map((registration) => registration.playerId),
    ]);
    const coPlayers = Array.from(
      new Set(
        Array.from(registeredIds)
          .filter((id) => id !== userId && frequentCoPlayers.has(id))
          .map((id) => frequentCoPlayers.get(id)!),
      ),
    ).slice(0, 3);

    if (!matchedPosition && !timeMatch && coPlayers.length === 0) continue;

    const score =
      (matchedPosition ? 40 : 0) +
      (timeMatch === 'declared' ? 30 : timeMatch === 'history' ? 15 : 0) +
      coPlayers.length * 15 +
      (sameLocalDay(start, now) ? 5 : 0) +
      5;
    const recommendation: GameRecommendation = {
      gameId: game.id,
      gameTitle: game.title ?? `${SPORTS[sport].label}球局`,
      sport,
      sportLabel: SPORTS[sport].label,
      startsAt: game.startsAt,
      venue: game.venue,
      headline: `${relativeDayLabel(start, now)}有一场适合你的${SPORTS[sport].label}局。`,
      reason: buildReason(matchedPosition, timeMatch, coPlayers),
      reasons: buildReasonTags(matchedPosition, timeMatch, coPlayers),
      score,
      position: matchedPosition,
      timeMatch,
      coPlayers,
    };
    if (
      !best ||
      recommendation.score > best.score ||
      (recommendation.score === best.score && recommendation.startsAt.localeCompare(best.startsAt) < 0)
    ) {
      best = recommendation;
    }
  }
  return best;
}

function buildReason(
  position: PositionId | null,
  timeMatch: GameRecommendation['timeMatch'],
  coPlayers: readonly string[],
): string {
  let sentence = '';
  if (position) {
    sentence += `你擅长${POSITION_LABELS[position]}，该球局刚好缺少${POSITION_LABELS[position]}`;
  }
  if (timeMatch === 'declared') {
    sentence += sentence ? '，且时间与你的空闲安排匹配' : '时间与你的空闲安排匹配';
  } else if (timeMatch === 'history') {
    sentence += sentence ? '，且时间与你常用的打球时段一致' : '时间与你常用的打球时段一致';
  }
  if (coPlayers.length > 0) {
    sentence += sentence
      ? `；本局还有 ${coPlayers.join('、')} 等你常一起打球的球友`
      : `本局有 ${coPlayers.join('、')} 等你常一起打球的球友`;
  }
  return sentence ? `${sentence}。` : '';
}

function buildReasonTags(
  position: PositionId | null,
  timeMatch: GameRecommendation['timeMatch'],
  coPlayers: readonly string[],
): string[] {
  const tags: string[] = [];
  if (position) tags.push(`位置契合：${POSITION_LABELS[position]}`);
  if (timeMatch === 'declared') tags.push('空闲时间匹配');
  else if (timeMatch === 'history') tags.push('常用时段匹配');
  if (coPlayers.length > 0) tags.push(`常一起打球：${coPlayers.join('、')}`);
  return tags;
}
