/** 领域类型：整个应用只依赖这一份词汇表。 */

export type PositionId = 'receiver' | 'setter' | 'outside' | 'middle' | 'opposite' | 'libero' | 'flexible';

export const VOLLEYBALL_SIGNUP_POSITIONS = ['receiver', 'outside', 'middle', 'setter', 'libero', 'opposite'] as const;

export interface PositionMeta {
  id: PositionId;
  label: string;
  short: string;
}

export const POSITIONS: readonly PositionMeta[] = [
  { id: 'receiver', label: '一传', short: '一' },
  { id: 'setter', label: '二传', short: '二' },
  { id: 'outside', label: '主攻', short: '主' },
  { id: 'middle', label: '副攻', short: '副' },
  { id: 'opposite', label: '接应', short: '接' },
  { id: 'libero', label: '自由人', short: '自' },
  { id: 'flexible', label: '灵活', short: '灵' },
] as const;

export const POSITION_LABELS: Record<PositionId, string> = {
  receiver: '一传',
  setter: '二传',
  outside: '主攻',
  middle: '副攻',
  opposite: '接应',
  libero: '自由人',
  flexible: '灵活',
};

export type SkillLevel = 'newbie' | 'casual' | 'advanced';

export const SKILL_LABELS: Record<SkillLevel, string> = {
  newbie: '新手',
  casual: '随和',
  advanced: '熟手',
};

export type CourtId = 'west' | 'middle' | 'east';

export interface CourtMeta {
  id: CourtId;
  label: string;
  /** 校园球场大致坐标，用于按距离推荐到场球场 */
  lat: number;
  lng: number;
}

export const COURTS: readonly CourtMeta[] = [
  { id: 'west', label: '西侧球场', lat: 40.1606, lng: 116.286 },
  { id: 'middle', label: '中间球场', lat: 40.1601, lng: 116.29 },
  { id: 'east', label: '东侧球场', lat: 40.1596, lng: 116.294 },
] as const;

export const COURT_LABELS: Record<CourtId, string> = {
  west: '西侧球场',
  middle: '中间球场',
  east: '东侧球场',
};

/** 人数超过已命名场地时，多出来的场地用虚拟槽位表示。 */
export type CourtSlotId = CourtId | `slot-${number}`;

export function courtSlotLabel(id: CourtSlotId): string {
  if (id.startsWith('slot-')) return `第 ${id.slice('slot-'.length)} 场地`;
  return COURT_LABELS[id as CourtId] ?? id;
}

export type PositionPrefs = Record<PositionId, number>;

/**
 * 组局草稿：方案卡、发布、重规划都读写同一个对象。
 * startsAt 使用本地时间字符串（YYYY-MM-DDTHH:mm），与 <input type="datetime-local"> 一致，
 * 既避免时区歧义，又能直接和 Open-Meteo 的本地小时序列比较。
 */
export interface Draft {
  sport?: import('./sports').SportId;
  racketFormat?: import('./sports').RacketFormat;
  venue?: string;
  indoor?: boolean;
  title: string;
  startsAt: string;
  durationMin: number;
  courtIds: CourtId[];
  targetPlayers: number;
  skillMix: Record<SkillLevel, number>;
  positionPrefs: PositionPrefs;
  maxCourts: number;
}

export interface PlayerInput {
  id: string;
  name: string;
  /** 首位是主位置，其余为可兼任位置。 */
  positions: PositionId[];
  /** 1—5，5 最强。用于分队时的实力均衡。 */
  skill: 1 | 2 | 3 | 4 | 5;
  source: 'registration' | 'estimated';
}

export interface TeamAssignment {
  id: string;
  label: string;
  players: PlayerInput[];
  roleCounts: Record<PositionId, number>;
  averageSkill: number;
}

export interface RotationMatch {
  courtId: CourtSlotId;
  home: string;
  away: string;
}

export interface RotationRound {
  index: number;
  label: string;
  startISO: string;
  endISO: string;
  matches: RotationMatch[];
  resting: string[];
}

export interface PlanWarning {
  code: string;
  message: string;
  severity: 'info' | 'warn';
}

export interface PlanFormat {
  teams: number;
  teamSize: number;
  courts: number;
  idle: number;
}

export interface PlanAlternative extends PlanFormat {
  id: string;
  note: string;
}

export interface PlanInput {
  draft: Draft;
  players: PlayerInput[];
}

export interface Plan {
  format: PlanFormat;
  teams: TeamAssignment[];
  rotation: RotationRound[];
  warnings: PlanWarning[];
  reasons: string[];
  alternatives: PlanAlternative[];
  /** 同一输入的方案指纹，用于判断“方案是否变化”。 */
  signature: string;
  generatedAt: string;
}
