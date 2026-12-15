import { toLocalInput } from './draft';
import {
  SPORTS,
  detectSport,
  isRacketSport,
  maxPlayers,
  minPlayers,
  supportsCourtType,
  type CourtType,
  type SportId,
} from './sports';
import type { CourtId, Draft, PositionPrefs, SkillLevel } from './types';

export interface IntentResult {
  patch: Partial<Draft>;
  understood: string[];
  uncertainty: string[];
  confidence: number;
  source: 'llm' | 'local';
}

const WEEKDAYS: Record<string, number> = {
  日: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

const EVENING = /今晚|今天晚上|晚上|夜里|傍晚/;
const AFTERNOON = /下午|中午/;

function nextWeekday(now: Date, target: number): Date {
  const date = new Date(now);
  const diff = (target - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + (diff === 0 ? 7 : diff));
  return date;
}

function matchDate(text: string, now: Date): { date: Date | null; label: string | null } {
  const base = new Date(now);
  if (/后天/.test(text)) {
    base.setDate(base.getDate() + 2);
    return { date: base, label: '后天' };
  }
  if (/明天|明晚/.test(text)) {
    base.setDate(base.getDate() + 1);
    return { date: base, label: '明天' };
  }
  if (/今天|今晚/.test(text)) {
    return { date: base, label: '今天' };
  }
  const week = text.match(/(?:周|星期)\s*([一二三四五六日天])/);
  if (week && week[1]) {
    const target = WEEKDAYS[week[1] === '天' ? '日' : week[1]];
    if (target !== undefined) {
      return { date: nextWeekday(now, target), label: `周${week[1]}` };
    }
  }
  return { date: null, label: null };
}

function matchTime(text: string): { hour: number; minute: number; explicit: boolean } | null {
  const half = text.match(/(\d{1,2})\s*点\s*半/);
  if (half && half[1]) return { hour: Number(half[1]), minute: 30, explicit: true };
  const colon = text.match(/(\d{1,2})\s*[:：]\s*(\d{1,2})/);
  if (colon && colon[1]) {
    return {
      hour: Number(colon[1]),
      minute: Number(colon[2] ?? 0),
      explicit: true,
    };
  }
  const point = text.match(/(\d{1,2})\s*[点时](?:\s*(\d{1,2})\s*分?)?/);
  if (point && point[1]) {
    return {
      hour: Number(point[1]),
      minute: Number(point[2] ?? 0),
      explicit: true,
    };
  }
  return null;
}

function shiftHour(hour: number, text: string): number {
  if (EVENING.test(text) && hour < 12) return hour + 12;
  if (AFTERNOON.test(text) && hour < 12) return hour + 12;
  return hour;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * 本地兜底解析：没有配置 LLM 时也能把常见说法变成结构化草稿。
 * 它不追求覆盖所有表达，而是保证“断网也能演示”，并且结果可被用户逐项修改。
 */
export function parseIntentLocal(
  text: string,
  now = new Date(),
  currentSport: SportId = 'volleyball',
  currentCourts = 1,
  currentCourtType: CourtType = 'full',
): IntentResult {
  const normalized = text.trim();
  const understood: string[] = [];
  const uncertainty: string[] = [];
  const patch: Partial<Draft> = {};
  const detected = detectSport(normalized);
  const sport = detected ?? currentSport;
  if (detected) {
    patch.sport = sport;
    understood.push('项目：' + SPORTS[sport].label);
  }
  if (isRacketSport(sport) && /单打|双打/.test(normalized)) {
    patch.racketFormat = /双打/.test(normalized) ? 'doubles' : 'singles';
  }
  let matched = 0;

  const sportChanged = detected !== undefined && detected !== currentSport;
  let courtType: CourtType = supportsCourtType(sport)
    ? !sportChanged && currentCourtType === 'half'
      ? 'half'
      : 'full'
    : 'full';
  if (supportsCourtType(sport)) {
    if (/半场/.test(normalized)) {
      courtType = 'half';
      patch.courtType = 'half';
      understood.push('场地：半场');
      matched += 1;
    } else if (/全场/.test(normalized)) {
      courtType = 'full';
      patch.courtType = 'full';
      understood.push('场地：全场');
      matched += 1;
    }
  }

  let courtCount = Math.max(1, Math.floor(currentCourts));
  const courts = normalized.match(/([两三2-3])\s*(?:块|片|个)?\s*(?:场|场地)/);
  if (courts && courts[1]) {
    const map: Record<string, number> = { 两: 2, 二: 2, 三: 3, '2': 2, '3': 3 };
    const value = map[courts[1]] ?? 2;
    patch.courtIds = (['west', 'middle', 'east'] as CourtId[]).slice(0, value);
    courtCount = patch.courtIds.length;
    understood.push(`场地：同时开 ${value} 块`);
    matched += 1;
  }

  const courtNames: Array<[RegExp, CourtId]> = [
    [/西侧|西边|西场/, 'west'],
    [/中间|中场/, 'middle'],
    [/东侧|东边|东场/, 'east'],
  ];
  const picked: CourtId[] = [];
  for (const [pattern, id] of courtNames) if (pattern.test(normalized)) picked.push(id);
  if (sport === 'volleyball' && picked.length > 0) {
    patch.courtIds = picked;
    courtCount = picked.length;
    understood.push(`场地：${picked.length} 块指定场地`);
  }

  const people = normalized.match(/(\d{1,2})\s*(?:个|名)?\s*人/);
  if (people && people[1]) {
    const minimum = minPlayers(sport, patch.racketFormat);
    const maximum = maxPlayers(sport, courtCount, courtType);
    const requested = Number(people[1]);
    const value = clampInt(requested, minimum, maximum);
    patch.targetPlayers = value;
    understood.push(`人数：约 ${value} 人`);
    if (requested > maximum) {
      uncertainty.push(
        `${SPORTS[sport].label} ${courtCount} 块场地${courtType === 'half' ? '（半场）' : ''}最多 ${maximum} 人，已按上限设置`,
      );
    }
    matched += 1;
  }

  const hours = normalized.match(/(\d+(?:\.\d+)?)\s*(?:个)?\s*小时/);
  if (hours && hours[1]) {
    patch.durationMin = clampInt(Number(hours[1]) * 60, 45, 240);
    understood.push(`时长：${patch.durationMin} 分钟`);
    matched += 1;
  }

  const dateMatch = matchDate(normalized, now);
  const timeMatch = matchTime(normalized);
  if (dateMatch.date || timeMatch) {
    const date = dateMatch.date ?? new Date(now);
    const reconstructed = timeMatch
      ? {
          hour: shiftHour(timeMatch.hour, normalized),
          minute: timeMatch.minute,
        }
      : { hour: 19, minute: 30 };
    date.setHours(reconstructed.hour, reconstructed.minute, 0, 0);
    patch.startsAt = toLocalInput(date);
    understood.push(
      `时间：${dateMatch.label ?? '今天'} ${String(reconstructed.hour).padStart(2, '0')}:${String(
        reconstructed.minute,
      ).padStart(2, '0')}`,
    );
    if (!timeMatch) uncertainty.push('没有听出具体几点，先按 19:30 估算');
    matched += 1;
  } else {
    uncertainty.push('没有听出日期，先沿用当前选择');
  }

  const wantsNewbie = /新手|零基础|初学|菜鸟|不太会/.test(normalized);
  const wantsAdvanced = /高手|老手|熟手|大神|水平高/.test(normalized);
  if (wantsNewbie || wantsAdvanced) {
    const target = patch.targetPlayers ?? SPORTS[sport].players;
    const advancedRatio = wantsAdvanced ? 0.45 : 0.12;
    const advanced = Math.round(target * advancedRatio);
    const newbie = Math.round(target * (wantsNewbie ? 0.6 : 0.2));
    patch.skillMix = {
      newbie,
      casual: Math.max(0, target - advanced - newbie),
      advanced,
    } as Record<SkillLevel, number>;
    understood.push(`水平：${wantsNewbie ? '新手居多' : '熟手居多'}`);
    matched += 1;
  }

  if (understood.length === 0) {
    uncertainty.push('没识别出明确需求，可以先手动填写，或用“周五晚 18 人，新手多”这样的说法');
  }

  const confidence = Math.min(0.95, 0.35 + matched * 0.15);
  return { patch, understood, uncertainty, confidence, source: 'local' };
}

/** 把 LLM 返回的补丁合并进草稿，并做合法性收敛。 */
export function mergeIntent(draft: Draft, patch: Partial<Draft>): Draft {
  const next: Draft = { ...draft, ...patch };
  if (patch.skillMix) next.skillMix = { ...draft.skillMix, ...patch.skillMix };
  if (patch.positionPrefs) {
    next.positionPrefs = {
      ...draft.positionPrefs,
      ...(patch.positionPrefs as Partial<PositionPrefs>),
    } as PositionPrefs;
  }
  return next;
}
