import { COURT_LABELS, courtSlotLabel, type CourtId, type CourtSlotId } from './types';

export const SPORTS = {
  volleyball: { label: '排球', players: 18, sizes: [3, 4, 5, 6, 7, 8] },
  football: { label: '足球', players: 10, sizes: [3, 4, 5, 7, 8, 11] },
  basketball: { label: '篮球', players: 10, sizes: [2, 3, 5] },
  tableTennis: { label: '乒乓球', players: 4, sizes: [1, 2] },
  tennis: { label: '网球', players: 4, sizes: [1, 2] },
  badminton: { label: '羽毛球', players: 4, sizes: [1, 2] },
} as const;
export type SportId = keyof typeof SPORTS;
export type RacketFormat = 'singles' | 'doubles';

export function isSport(value: unknown): value is SportId {
  return typeof value === 'string' && Object.hasOwn(SPORTS, value);
}

export function isRacketSport(sport: SportId): boolean {
  return SPORTS[sport].sizes[0] === 1;
}

export function minPlayers(sport: SportId, format: RacketFormat = 'singles'): number {
  if (sport === 'volleyball') return 4;
  return isRacketSport(sport) && format === 'doubles' ? 4 : SPORTS[sport].sizes[0] * 2;
}

export function sportCourtLabel(sport: SportId, id: CourtSlotId): string {
  if (id.startsWith('slot-')) return courtSlotLabel(id);
  const courtId = id as CourtId;
  if (sport === 'volleyball') return COURT_LABELS[courtId];
  const number = courtId === 'west' ? 1 : courtId === 'middle' ? 2 : 3;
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
