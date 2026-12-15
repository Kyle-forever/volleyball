import { COURT_LABELS, type CourtId } from './types';

export const SPORTS = {
  volleyball: { label: '排球', players: 18, courtCapacity: 14, sizes: [3, 4, 5, 6, 7, 8] },
  football: { label: '足球', players: 10, courtCapacity: 32, sizes: [3, 4, 5, 7, 8, 11] },
  basketball: { label: '篮球', players: 10, courtCapacity: 20, sizes: [2, 3, 5] },
  tableTennis: { label: '乒乓球', players: 4, courtCapacity: 6, sizes: [1, 2] },
  tennis: { label: '网球', players: 4, courtCapacity: 6, sizes: [1, 2] },
  badminton: { label: '羽毛球', players: 4, courtCapacity: 6, sizes: [1, 2] },
} as const;
export type SportId = keyof typeof SPORTS;
export type RacketFormat = 'singles' | 'doubles';
export type CourtType = 'half' | 'full';

export const COURT_TYPE_LABELS: Record<CourtType, string> = {
  half: '半场',
  full: '全场',
};

export function isSport(value: unknown): value is SportId {
  return typeof value === 'string' && Object.hasOwn(SPORTS, value);
}

export function isRacketSport(sport: SportId): boolean {
  return SPORTS[sport].sizes[0] === 1;
}

/** 只有篮球和足球区分半场 / 全场。 */
export function supportsCourtType(sport: SportId): boolean {
  return sport === 'basketball' || sport === 'football';
}

export function courtCapacity(sport: SportId, courtType: CourtType = 'full'): number {
  const capacity = SPORTS[sport].courtCapacity;
  return supportsCourtType(sport) && courtType === 'half' ? Math.floor(capacity / 2) : capacity;
}

export function minPlayers(sport: SportId, format: RacketFormat = 'singles'): number {
  if (sport === 'volleyball') return 4;
  return isRacketSport(sport) && format === 'doubles' ? 4 : SPORTS[sport].sizes[0] * 2;
}

/** 单个球局允许的最大报名人数 = 场地数 × 单场容量；篮球/足球半场容量减半。 */
export function maxPlayers(sport: SportId, courts = 1, courtType: CourtType = 'full'): number {
  return Math.max(1, Math.floor(courts)) * courtCapacity(sport, courtType);
}

export function sportCourtLabel(sport: SportId, id: CourtId): string {
  if (sport === 'volleyball') return COURT_LABELS[id];
  const number = id === 'west' ? 1 : id === 'middle' ? 2 : 3;
  return (sport === 'tableTennis' ? '球台 ' : '场地 ') + number;
}

export function detectSport(text: string): SportId | undefined {
  if (/羽毛球/.test(text)) return 'badminton';
  if (/乒乓|兵乓/.test(text)) return 'tableTennis';
  if (/网球/.test(text)) return 'tennis';
  if (/篮球/.test(text)) return 'basketball';
  if (/足球|踢球/.test(text)) return 'football';
  if (/排球/.test(text)) return 'volleyball';
}
