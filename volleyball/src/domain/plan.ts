import { SPORTS, isRacketSport } from './sports';
import { addMinutes, formatTime, normalizeDraft } from './draft';
import {
  COURTS,
  COURT_LABELS,
  POSITIONS,
  POSITION_LABELS,
  SKILL_LABELS,
  type CourtId,
  type Draft,
  type Plan,
  type PlanAlternative,
  type PlanFormat,
  type PlanInput,
  type PlanWarning,
  type PlayerInput,
  type PositionId,
  type RotationMatch,
  type RotationRound,
  type TeamAssignment,
} from './types';

const TEAM_IDS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const SKILL_VALUE = { newbie: 2, casual: 3, advanced: 4 } as const;

/* ------------------------------------------------------------------ */
/* 玩家来源：真实报名 + 按草稿估算补足                                   */
/* ------------------------------------------------------------------ */

function allocate(weights: number[], total: number): number[] {
  const sum = weights.reduce((acc, value) => acc + Math.max(0, value), 0);
  if (total <= 0) return weights.map(() => 0);
  if (sum <= 0) {
    const result = weights.map(() => 0);
    result[0] = total;
    return result;
  }
  const raw = weights.map((value) => (Math.max(0, value) / sum) * total);
  const floors = raw.map(Math.floor);
  let rest = total - floors.reduce((acc, value) => acc + value, 0);
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const item of order) {
    if (rest <= 0) break;
    floors[item.index] = (floors[item.index] ?? 0) + 1;
    rest -= 1;
  }
  return floors;
}

function skillPool(draft: Draft, total: number): Array<1 | 2 | 3 | 4 | 5> {
  const counts = allocate([draft.skillMix.newbie, draft.skillMix.casual, draft.skillMix.advanced], total);
  const pool: Array<1 | 2 | 3 | 4 | 5> = [];
  (['newbie', 'casual', 'advanced'] as const).forEach((level, index) => {
    for (let i = 0; i < (counts[index] ?? 0); i += 1) pool.push(SKILL_VALUE[level]);
  });
  while (pool.length < total) pool.push(3);
  return pool.slice(0, total);
}

/** 没有真实报名时，用位置偏好 + 水平结构生成可解释的“预估球员”。 */
export function synthesizePlayers(draft: Draft): PlayerInput[] {
  const total = draft.targetPlayers;
  const weights = POSITIONS.map((position) =>
    (draft.sport ?? 'volleyball') === 'volleyball'
      ? draft.positionPrefs[position.id]
      : Number(position.id === 'flexible'),
  );
  const counts = allocate(weights, total);
  const skills = skillPool(draft, total);
  const players: PlayerInput[] = [];
  let cursor = 0;
  POSITIONS.forEach((position, index) => {
    for (let i = 0; i < (counts[index] ?? 0); i += 1) {
      players.push({
        id: `est-${cursor + 1}`,
        name: `球友 ${String(cursor + 1).padStart(2, '0')}`,
        positions: [position.id],
        skill: skills[cursor] ?? 3,
        source: 'estimated',
      });
      cursor += 1;
    }
  });
  return players;
}

/** 已报名的人优先，人数不足时按草稿估算补齐——这样“报名 → 重规划”是连续的。 */
export function mergePlayers(draft: Draft, registered: PlayerInput[]): PlayerInput[] {
  if (registered.length === 0) return synthesizePlayers(draft);
  const pool = synthesizePlayers({
    ...draft,
    targetPlayers: draft.targetPlayers,
  });
  const filled = [...registered];
  let index = 0;
  while (filled.length < draft.targetPlayers && index < pool.length) {
    const candidate = pool[index];
    index += 1;
    if (candidate) filled.push({ ...candidate, id: `${candidate.id}-fill` });
  }
  return filled;
}

/* ------------------------------------------------------------------ */
/* 赛制选择                                                            */
/* ------------------------------------------------------------------ */

function idealTeamSize(draft: Draft, players: number): number {
  if (draft.sport === 'football') return players >= 22 ? 11 : players >= 14 ? 7 : 5;
  if (draft.sport === 'basketball') return players >= 10 ? 5 : 3;
  if (players <= 9) return Math.max(3, Math.floor(players / 2));
  const mix = draft.skillMix;
  const total = Math.max(1, mix.newbie + mix.casual + mix.advanced);
  if (mix.newbie / total >= 0.6) return 4;
  if (mix.advanced / total >= 0.4) return 6;
  return 5;
}

interface FormatCandidate extends PlanFormat {
  id: string;
  cost: number;
  playRatio: number;
  restTeams: number;
}

export function rankFormats(
  players: number,
  maxCourts: number,
  idealSize: number,
  sizes: readonly number[] = SPORTS.volleyball.sizes,
): FormatCandidate[] {
  const candidates: FormatCandidate[] = [];
  for (const teamSize of sizes) {
    const teams = Math.ceil(players / teamSize);
    if (teams < 2) continue;
    const courts = Math.min(maxCourts, Math.floor(teams / 2));
    if (courts < 1) continue;
    const idle = teams * teamSize - players;
    const playing = Math.min(courts * 2, teams);
    const restTeams = teams - playing;
    const cost = idle * 1 + (restTeams / teams) * 8 + Math.abs(teamSize - idealSize) * 1.5 + teams * 0.05;
    candidates.push({
      id: `${teams}x${teamSize}`,
      teams,
      teamSize,
      courts,
      idle,
      cost,
      playRatio: playing / teams,
      restTeams,
    });
  }
  const simultaneous = candidates.filter((format) => format.teams <= maxCourts * 2);
  const preferred = sizes === SPORTS.volleyball.sizes && simultaneous.length ? simultaneous : candidates;
  return preferred.sort((a, b) => a.cost - b.cost);
}

/* ------------------------------------------------------------------ */
/* 分队：先按实力蛇形均衡，再做位置修复与局部搜索                         */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function averageSkill(team: PlayerInput[]): number {
  if (team.length === 0) return 0;
  return team.reduce((acc, player) => acc + player.skill, 0) / team.length;
}

export function roleCounts(team: PlayerInput[]): Record<PositionId, number> {
  const counts = {} as Record<PositionId, number>;
  for (const position of POSITIONS) counts[position.id] = 0;
  for (const player of team) {
    const primary = player.positions[0] ?? 'flexible';
    counts[primary] += 1;
  }
  return counts;
}

function evaluate(teams: PlayerInput[][], available: Record<PositionId, number>): number {
  const teamCount = teams.length;
  let cost = 0;
  for (const position of POSITIONS) {
    const target = available[position.id] / teamCount;
    for (const team of teams) {
      const count = team.filter((player) => (player.positions[0] ?? 'flexible') === position.id).length;
      cost += Math.abs(count - target) * 0.6;
    }
    if ((position.id === 'setter' || position.id === 'libero') && available[position.id] >= teamCount) {
      for (const team of teams) {
        if (!team.some((player) => (player.positions[0] ?? 'flexible') === position.id)) cost += 5;
      }
    }
  }
  const averages = teams.map(averageSkill);
  const mean = averages.reduce((acc, value) => acc + value, 0) / Math.max(1, averages.length);
  const variance = averages.reduce((acc, value) => acc + (value - mean) ** 2, 0) / Math.max(1, averages.length);
  cost += Math.sqrt(variance) * 3;
  const sizes = teams.map((team) => team.length);
  cost += (Math.max(...sizes) - Math.min(...sizes)) * 0.5;
  return cost;
}

function distributeBySnake(players: PlayerInput[], teams: number): PlayerInput[][] {
  const sorted = [...players].sort(
    (a, b) => b.skill - a.skill || a.positions.length - b.positions.length || a.id.localeCompare(b.id),
  );
  const base = Math.floor(players.length / teams);
  const remainder = players.length % teams;
  const capacity = Array.from({ length: teams }, (_, index) => base + (index < remainder ? 1 : 0));
  const buckets: PlayerInput[][] = Array.from({ length: teams }, () => []);
  let cursor = 0;
  let round = 0;
  while (cursor < sorted.length) {
    const order = round % 2 === 0 ? [...Array(teams).keys()] : [...Array(teams).keys()].reverse();
    for (const index of order) {
      if (cursor >= sorted.length) break;
      const capacityLeft = capacity[index] ?? 0;
      if (buckets[index]!.length >= capacityLeft) continue;
      const player = sorted[cursor];
      if (!player) break;
      buckets[index]!.push(player);
      cursor += 1;
    }
    round += 1;
  }
  return buckets;
}

function localSearch(
  teams: PlayerInput[][],
  available: Record<PositionId, number>,
  seed: number,
  iterations: number,
): PlayerInput[][] {
  const best = teams.map((team) => [...team]);
  let bestCost = evaluate(best, available);
  const random = mulberry32(seed);
  for (let step = 0; step < iterations; step += 1) {
    const from = Math.floor(random() * best.length);
    const to = Math.floor(random() * best.length);
    if (from === to) continue;
    const fromTeam = best[from];
    const toTeam = best[to];
    if (!fromTeam || !toTeam) continue;
    const a = Math.floor(random() * fromTeam.length);
    const b = Math.floor(random() * toTeam.length);
    const first = fromTeam[a];
    const second = toTeam[b];
    if (!first || !second) continue;
    fromTeam[a] = second;
    toTeam[b] = first;
    const nextCost = evaluate(best, available);
    if (nextCost + 1e-9 < bestCost) {
      bestCost = nextCost;
    } else {
      fromTeam[a] = first;
      toTeam[b] = second;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* 轮换：圆桌轮转，保证每队上场次数均衡                                   */
/* ------------------------------------------------------------------ */

function buildRotation(teams: TeamAssignment[], courts: number, draft: Draft): RotationRound[] {
  const ids = teams.map((team) => team.id);
  const list = ids.length % 2 === 0 ? [...ids] : [...ids, 'BYE'];
  const totalRounds = list.length - 1;
  const waves = Math.ceil(Math.floor(ids.length / 2) / courts);
  const namedCourts: CourtId[] =
    draft.courtIds.length > 0 ? draft.courtIds : COURTS.slice(0, courts).map((court) => court.id);
  const courtIds: RotationMatch['courtId'][] = Array.from(
    { length: courts },
    (_, index) => namedCourts[index] ?? (`slot-${index + 1}` as const),
  );
  const scheduledRounds = Math.min(totalRounds, Math.max(1, Math.floor(draft.durationMin / (waves * 10))));
  const perRound = Math.floor(draft.durationMin / Math.max(1, scheduledRounds * waves));
  const rounds: RotationRound[] = [];
  for (let round = 0; round < scheduledRounds; round += 1) {
    const pairings: Array<{ home: string; away: string }> = [];
    for (let i = 0; i < list.length / 2; i += 1) {
      const home = list[i];
      const away = list[list.length - 1 - i];
      if (!home || !away || home === 'BYE' || away === 'BYE') continue;
      pairings.push({ home, away });
    }
    for (let offset = 0; offset < pairings.length; offset += courts) {
      const matches: RotationMatch[] = pairings.slice(offset, offset + courts).map((match, index) => ({
        ...match,
        courtId: courtIds[index]!,
      }));
      const playing = new Set(matches.flatMap((match) => [match.home, match.away]));
      const index = rounds.length;
      const startISO = addMinutes(draft.startsAt, index * perRound);
      rounds.push({
        index,
        label: '第 ' + (index + 1) + ' 局',
        startISO,
        endISO: addMinutes(startISO, perRound),
        matches,
        resting: ids.filter((id) => !playing.has(id)),
      });
    }
    const last = list.pop();
    if (last) list.splice(1, 0, last);
  }
  return rounds;
}

/* ------------------------------------------------------------------ */
/* 组装方案                                                            */
/* ------------------------------------------------------------------ */

export function hashSignature(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  return Math.abs(hash).toString(36);
}

function formatNote(format: FormatCandidate): string {
  const rest = format.restTeams > 0 ? `每局 ${format.restTeams} 队轮换` : '每局全部上场';
  const idle = format.idle > 0 ? `空 ${format.idle} 位` : '人数刚好';
  return `${format.teams} 队 × ${format.teamSize} 人 · ${format.courts} 块场地 · ${idle} · ${rest}`;
}

export function buildPlan(input: PlanInput): Plan {
  const draft = normalizeDraft(input.draft);
  const players = input.players.length > 0 ? input.players : synthesizePlayers(draft);
  const idealSize = idealTeamSize(draft, players.length);
  const sport = draft.sport ?? 'volleyball';
  const size = draft.racketFormat === 'doubles' ? 2 : 1;
  const sizes = isRacketSport(sport) ? [size] : SPORTS[sport].sizes;
  const formats = rankFormats(players.length, draft.maxCourts, isRacketSport(sport) ? size : idealSize, sizes);
  const best: FormatCandidate = formats[0] ?? {
    id: '2x4',
    teams: 2,
    teamSize: Math.max(3, Math.ceil(players.length / 2)),
    courts: 1,
    idle: 0,
    cost: 0,
    playRatio: 1,
    restTeams: 0,
  };

  const available = {} as Record<PositionId, number>;
  for (const position of POSITIONS) available[position.id] = 0;
  for (const player of players) {
    const primary = player.positions[0] ?? 'flexible';
    available[primary] += 1;
  }

  let rosters = distributeBySnake(players, best.teams);
  rosters = localSearch(rosters, available, 20261207, 900);

  const teams: TeamAssignment[] = rosters.map((roster, index) => ({
    id: TEAM_IDS[index] ?? `T${index}`,
    label: `${TEAM_IDS[index] ?? index + 1} 队`,
    players: [...roster].sort((a, b) => b.skill - a.skill || a.id.localeCompare(b.id)),
    roleCounts: roleCounts(roster),
    averageSkill: Number(averageSkill(roster).toFixed(1)),
  }));

  const rotation = buildRotation(teams, best.courts, draft);
  const warnings: PlanWarning[] = [];

  if (players.length < draft.targetPlayers) {
    warnings.push({
      code: 'under-target',
      message: `当前 ${players.length} 人，距离目标还差 ${draft.targetPlayers - players.length} 人`,
      severity: 'info',
    });
  }
  if (best.idle > 0) {
    warnings.push({
      code: 'idle',
      message: `每队人数不整除，会有 ${best.idle} 个空位；补人到 ${Math.ceil(players.length / best.teams) * best.teams} 人可满编`,
      severity: 'info',
    });
  }
  if (sport === 'volleyball' && available.setter < best.teams) {
    warnings.push({
      code: 'setter-short',
      message: `可分配二传只有 ${available.setter} 名，${best.teams - available.setter} 队需要由灵活队员兼任二传`,
      severity: 'warn',
    });
  }
  if (sport === 'volleyball' && available.libero === 0 && best.teams > 1) {
    warnings.push({
      code: 'libero-none',
      message: '没有填写自由人偏好，防守位置将由后排队员分担',
      severity: 'info',
    });
  }
  const teamSizes = teams.map((team) => team.players.length);
  if (!isRacketSport(sport) && Math.min(...teamSizes) < Math.min(4, best.teamSize)) {
    warnings.push({
      code: 'small-team',
      message: `有队伍只有 ${Math.min(...teamSizes)} 人，建议补人或改为小场`,
      severity: 'warn',
    });
  }
  if (best.courts < draft.maxCourts) {
    warnings.push({
      code: 'courts-capped',
      message: `按当前人数，实际只需 ${best.courts} 块场地（上限 ${draft.maxCourts} 块），其余场地暂不启用`,
      severity: 'info',
    });
  }
  if (rotation.length > 0 && draft.durationMin / rotation.length < 15) {
    warnings.push({
      code: 'short-round',
      message: `轮换 ${rotation.length} 局，按当前时长平均每局不足 15 分钟，可增加场地或延长时长`,
      severity: 'warn',
    });
  }

  const reasons: string[] = [
    `${players.length} 人分成 ${best.teams} 队（${teamSizes.join(' / ')} 人）`,
    `${best.courts} 块场地同时开打，${best.restTeams > 0 ? `每局 ${best.restTeams} 队轮换休息` : '每局所有队伍都能上场'}`,
    `轮换 ${rotation.length} 局，每局约 ${Math.floor(draft.durationMin / Math.max(1, rotation.length))} 分钟`,
    `${sport === 'volleyball' ? '按位置偏好与实力分配' : '按实力分配'}：${teams.map((team) => `${team.label}平均 ${team.averageSkill}`).join('，')}`,
  ];

  const alternatives: PlanAlternative[] = formats
    .filter((format) => format.id !== best.id)
    .slice(0, 2)
    .map((format) => ({
      id: format.id,
      teams: format.teams,
      teamSize: format.teamSize,
      courts: format.courts,
      idle: format.idle,
      note: formatNote(format),
    }));

  const signature = hashSignature(
    `${sport}|${best.id}|${teams.map((team) => `${team.id}:${team.players.map((player) => player.id).join(',')}`).join('|')}`,
  );

  return {
    format: {
      teams: best.teams,
      teamSize: best.teamSize,
      courts: best.courts,
      idle: best.idle,
    },
    teams,
    rotation,
    warnings,
    reasons,
    alternatives,
    signature,
    generatedAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* 展示辅助                                                            */
/* ------------------------------------------------------------------ */

export function describeTeamRoles(team: TeamAssignment): string {
  return POSITIONS.filter((position) => team.roleCounts[position.id] > 0)
    .map((position) => `${position.label} ${team.roleCounts[position.id]}`)
    .join(' · ');
}

export function describeSkill(skill: number): string {
  if (skill >= 4.5) return '偏强';
  if (skill >= 3.5) return '均衡偏强';
  if (skill >= 2.5) return '均衡';
  return SKILL_LABELS.newbie;
}

export function courtLabel(courtId: CourtId): string {
  return COURT_LABELS[courtId];
}

export function positionLabel(position: PositionId): string {
  return POSITION_LABELS[position];
}

export function rotationTimeLabel(round: RotationRound): string {
  return `${formatTime(round.startISO)}–${formatTime(round.endISO)}`;
}
