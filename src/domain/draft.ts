import { COURTS, POSITIONS, type CourtId, type Draft, type PositionPrefs, type SkillLevel } from './types';

import {
  SPORTS,
  courtCapacity,
  isRacketSport,
  maxPlayers,
  minPlayers,
  supportsCourtType,
  type SportId,
} from './sports';

export const MIN_PLAYERS = 4;
export const MIN_DURATION = 45;
export const MAX_DURATION = 240;

export function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Date -> "YYYY-MM-DDTHH:mm"（本地时间，不补时区）。 */
export function toLocalInput(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}`;
}

export function nextSlot(now: Date, hour: number, minute: number, minLeadMinutes = 90): Date {
  const candidate = new Date(now);
  candidate.setHours(hour, minute, 0, 0);
  if (candidate.getTime() - now.getTime() < minLeadMinutes * 60_000) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate;
}

export function emptyPrefs(): PositionPrefs {
  const prefs = {} as PositionPrefs;
  for (const position of POSITIONS) prefs[position.id] = 0;
  return prefs;
}

export function createDefaultDraft(now = new Date()): Draft {
  const start = nextSlot(now, 19, 30);
  const skillMix: Record<SkillLevel, number> = {
    newbie: 9,
    casual: 7,
    advanced: 2,
  };
  return {
    title: '周五晚 · 18 人局',
    startsAt: toLocalInput(start),
    durationMin: 120,
    courtIds: ['west', 'middle'],
    targetPlayers: 18,
    skillMix,
    positionPrefs: {
      receiver: 0,
      setter: 3,
      outside: 5,
      middle: 3,
      opposite: 2,
      libero: 2,
      flexible: 3,
    },
    maxCourts: 3,
  };
}

export interface DraftIssue {
  field: keyof Draft | 'players';
  message: string;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** 把外部输入（LLM、表单、URL）收敛成合法草稿，避免脏数据进入求解器。 */
export function normalizeDraft(input: Draft): Draft {
  const sport = input.sport ?? 'volleyball';
  const courtType = supportsCourtType(sport)
    ? input.courtType === 'half'
      ? 'half'
      : 'full'
    : undefined;
  const validCourts = input.courtIds.filter((id) => COURTS.some((court) => court.id === id));
  const uniqueCourts = Array.from(new Set<CourtId>(validCourts));
  const skillMix: Record<SkillLevel, number> = {
    newbie: Math.max(0, Math.round(input.skillMix.newbie) || 0),
    casual: Math.max(0, Math.round(input.skillMix.casual) || 0),
    advanced: Math.max(0, Math.round(input.skillMix.advanced) || 0),
  };
  const courtIds: CourtId[] = uniqueCourts.length > 0 ? uniqueCourts.slice(0, 3) : ['west'];
  const positionPrefs = emptyPrefs();
  for (const position of POSITIONS) {
    positionPrefs[position.id] = Math.max(0, Math.round(input.positionPrefs[position.id]) || 0);
  }
  return {
    ...input,
    title: input.title.trim().slice(0, 40) || '临时球局',
    startsAt: input.startsAt,
    durationMin: clamp(input.durationMin, MIN_DURATION, MAX_DURATION),
    targetPlayers: clamp(
      input.targetPlayers,
      minPlayers(sport, input.racketFormat),
      maxPlayers(sport, courtIds.length, courtType),
    ),
    courtType,
    courtIds,
    skillMix,
    positionPrefs,
    maxCourts: Math.max(1, uniqueCourts.length),
  };
}

export function validateDraft(draft: Draft, now = new Date()): DraftIssue[] {
  const issues: DraftIssue[] = [];
  const start = new Date(draft.startsAt);
  if (Number.isNaN(start.getTime())) {
    issues.push({ field: 'startsAt', message: '请选择有效的开始时间' });
  } else if (start.getTime() < now.getTime() - 5 * 60_000) {
    issues.push({ field: 'startsAt', message: '开始时间已经过去了' });
  }
  const sport = draft.sport ?? 'volleyball';
  const minimum = minPlayers(sport, draft.racketFormat);
  const courts = Math.max(1, draft.courtIds.length);
  const courtType = supportsCourtType(sport) && draft.courtType === 'half' ? 'half' : 'full';
  const maximum = maxPlayers(sport, courts, courtType);
  if (!Number.isInteger(draft.targetPlayers) || draft.targetPlayers < minimum) {
    issues.push({
      field: 'targetPlayers',
      message: '预计人数至少为 ' + minimum + ' 人',
    });
  }
  if (isRacketSport(sport) && draft.racketFormat === 'doubles' && draft.targetPlayers % 2 !== 0) {
    issues.push({
      field: 'targetPlayers',
      message: '双打请填写偶数人数，以便每组两人',
    });
  }
  if (sport !== 'volleyball' && !draft.venue?.trim()) {
    issues.push({ field: 'venue', message: '请填写球局地点' });
  }
  if (draft.targetPlayers > maximum)
    issues.push({
      field: 'targetPlayers',
      message: `${SPORTS[sport].label}球局${courtType === 'half' ? '（半场）' : ''}最多 ${maximum} 人（${courts} 块场地 × ${courtCapacity(sport, courtType)} 人），请减少人数、增加场地或拆成多场`,
    });
  if (draft.courtIds.length === 0) issues.push({ field: 'courtIds', message: '至少选一块场地' });
  if (draft.durationMin < MIN_DURATION) issues.push({ field: 'durationMin', message: '时长至少 45 分钟' });
  return issues;
}

export function sportDefaults(sport: SportId): Partial<Draft> {
  const courtIds: CourtId[] = sport === 'volleyball' ? ['west', 'middle'] : ['west'];
  const courtType = supportsCourtType(sport) ? 'full' : undefined;
  return {
    sport,
    racketFormat: 'singles',
    courtType,
    title: SPORTS[sport].label + '约球',
    venue: '',
    indoor: false,
    targetPlayers: Math.min(SPORTS[sport].players, maxPlayers(sport, courtIds.length, courtType)),
    courtIds,
    positionPrefs: { ...emptyPrefs(), flexible: 1 },
  };
}

export function formatDay(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--';
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diffDays = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000);
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '明天';
  if (diffDays === 2) return '后天';
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return weekdays[date.getDay()] ?? '--';
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--';
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatDayTime(iso: string, now = new Date()): string {
  return `${formatDay(iso, now)} ${formatTime(iso)}`;
}

export function addMinutes(iso: string, minutes: number): string {
  const date = new Date(iso);
  date.setMinutes(date.getMinutes() + minutes);
  return toLocalInput(date);
}

export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
}
