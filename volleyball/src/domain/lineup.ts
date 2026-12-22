import { applyTeams } from './court';
import { POSITIONS, type PlayerInput, type Plan, type TeamAssignment } from './types';

const POSITION_SET = new Set(POSITIONS.map(({ id }) => id));
const PLAYER_SKILLS = new Set([1, 2, 3, 4, 5]);

/** 队长发布到云端的正式阵容快照。 */
export interface LineupSnapshot {
  gameId: string;
  /** 按队伍顺序保存；同队球员顺序即球场站位顺序。 */
  teams: PlayerInput[][];
  /** 发布时的报名名单，用来判断之后是否有人加入或退出。 */
  rosterIds: string[];
  publishedBy: string;
  publisherName: string;
  publishedAt: string;
}

export type LineupStatus = 'none' | 'official' | 'stale';

export function rosterIdsOf(players: readonly { id: string }[]): string[] {
  return [...new Set(players.map((player) => player.id))].sort();
}

function sameRoster(left: readonly string[], right: readonly string[]): boolean {
  const a = [...new Set(left)].sort();
  const b = [...new Set(right)].sort();
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export function buildLineupSnapshot(
  gameId: string,
  plan: Plan,
  publisher: { id: string; name: string },
  publishedAt = new Date().toISOString(),
): LineupSnapshot {
  const teams = plan.teams.map((team) =>
    team.players.map((player) => ({ ...player, positions: [...player.positions] })),
  );
  return {
    gameId,
    teams,
    rosterIds: rosterIdsOf(teams.flat()),
    publishedBy: publisher.id,
    publisherName: publisher.name.trim() || '队长',
    publishedAt,
  };
}

function parsePlayer(raw: unknown): PlayerInput | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== 'string' || !value.id || typeof value.name !== 'string' || !value.name) return null;
  if (!PLAYER_SKILLS.has(value.skill as number)) return null;
  if (!Array.isArray(value.positions) || value.positions.length === 0) return null;
  const positions = value.positions;
  if (
    !positions.every(
      (position) => typeof position === 'string' && POSITION_SET.has(position as PlayerInput['positions'][number]),
    )
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    positions: [...new Set(positions as PlayerInput['positions'])],
    skill: value.skill as PlayerInput['skill'],
    source: value.source === 'estimated' ? 'estimated' : 'registration',
  };
}

/** 校验来自数据库或本地存储的阵容数据，损坏时返回 null，由调用方回退到自动分队。 */
export function parseLineupTeams(raw: unknown): PlayerInput[][] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const teams: PlayerInput[][] = [];
  for (const rawTeam of raw) {
    if (!Array.isArray(rawTeam)) return null;
    const team: PlayerInput[] = [];
    for (const item of rawTeam) {
      const player = parsePlayer(item);
      if (!player) return null;
      team.push(player);
    }
    if (team.length === 0) return null;
    teams.push(team);
  }
  return teams;
}

/**
 * 把正式阵容叠回当前自动分队的基础方案。
 * 名单或队伍数量不一致时返回 null，说明发布后报名名单已经变化。
 */
export function restoreLineupPlan(
  base: Plan,
  snapshot: LineupSnapshot,
  currentRosterIds: readonly string[],
): Plan | null {
  const teams = parseLineupTeams(snapshot.teams);
  if (!teams || teams.length !== base.teams.length) return null;
  const publishedIds = teams.flatMap((team) => team.map((player) => player.id));
  if (publishedIds.length !== new Set(publishedIds).size) return null;
  if (!sameRoster(publishedIds, currentRosterIds) || !sameRoster(snapshot.rosterIds, currentRosterIds)) return null;
  return applyTeams(base, teams);
}

export function resolveLineup(
  base: Plan,
  snapshot: LineupSnapshot | null,
  currentRosterIds: readonly string[],
): { plan: Plan; status: LineupStatus } {
  if (!snapshot) return { plan: base, status: 'none' };
  const plan = restoreLineupPlan(base, snapshot, currentRosterIds);
  return plan ? { plan, status: 'official' } : { plan: base, status: 'stale' };
}

/** 比较当前站位与基准阵容的球员顺序、位置和水平，用于判断是否有未同步调整。 */
export function lineupsDiffer(current: Plan, baseline: Plan): boolean {
  if (current.teams.length !== baseline.teams.length) return true;
  return current.teams.some((team, index) => {
    const other = baseline.teams[index];
    if (!other || team.id !== other.id || team.players.length !== other.players.length) return true;
    return team.players.some((player, playerIndex) => {
      const peer = other.players[playerIndex];
      if (!peer) return true;
      return (
        player.id !== peer.id ||
        player.skill !== peer.skill ||
        player.positions.length !== peer.positions.length ||
        player.positions.some((position, positionIndex) => position !== peer.positions[positionIndex])
      );
    });
  });
}

/** 房主可以调整所有人；普通成员只能操作自己。 */
export function canAdjustPlayer(
  playerId: string | undefined,
  actorId: string | undefined,
  canEditAll: boolean,
): boolean {
  if (canEditAll) return true;
  return Boolean(playerId && actorId && playerId === actorId);
}

/** 普通成员只能与自己同队的球员换位，不能借换位改动其他队伍。 */
export function canSwapPlayer(
  teams: readonly TeamAssignment[],
  actorId: string | undefined,
  targetId: string | undefined,
  canEditAll: boolean,
): boolean {
  if (canEditAll) return true;
  if (!actorId || !targetId) return false;
  const team = teams.find((item) => item.players.some((player) => player.id === actorId));
  return Boolean(team?.players.some((player) => player.id === targetId));
}
