import type { Plan } from './types';

export interface PlanChange {
  id: string;
  kind: 'format' | 'roster' | 'rotation' | 'warning';
  message: string;
}

function teamOf(plan: Plan, playerId: string): string | null {
  for (const team of plan.teams) {
    if (team.players.some((player) => player.id === playerId)) return team.id;
  }
  return null;
}

/**
 * 方案 diff：只回答“变了什么”，不自动替用户决定。
 * 这是“控制权留在人手里”的具体实现。
 */
export function diffPlans(previous: Plan | null, next: Plan): PlanChange[] {
  if (!previous) return [];
  const changes: PlanChange[] = [];

  if (
    previous.format.teams !== next.format.teams ||
    previous.format.teamSize !== next.format.teamSize ||
    previous.format.courts !== next.format.courts
  ) {
    changes.push({
      id: 'format',
      kind: 'format',
      message: `赛制从 ${previous.format.teams} 队 × ${previous.format.teamSize} 人改为 ${next.format.teams} 队 × ${next.format.teamSize} 人`,
    });
  }

  const moved: string[] = [];
  const allPlayers = new Set(next.teams.flatMap((team) => team.players.map((player) => player.id)));
  for (const team of next.teams) {
    for (const player of team.players) {
      const before = teamOf(previous, player.id);
      if (before && before !== team.id) moved.push(`${player.name}：${before} → ${team.id}`);
    }
  }
  if (moved.length > 0) {
    const preview = moved.slice(0, 3).join('；');
    changes.push({
      id: 'roster',
      kind: 'roster',
      message: `${moved.length} 名球友换了队伍${moved.length > 3 ? '…' : ''}：${preview}`,
    });
  }

  const removed = [...new Set(previous.teams.flatMap((team) => team.players.map((player) => player.id)))].filter(
    (id) => !allPlayers.has(id),
  );
  if (removed.length > 0) {
    changes.push({ id: 'removed', kind: 'roster', message: `${removed.length} 名球友不在本次方案中` });
  }

  if (previous.rotation.length !== next.rotation.length) {
    changes.push({
      id: 'rotation',
      kind: 'rotation',
      message: `轮换从 ${previous.rotation.length} 局调整为 ${next.rotation.length} 局`,
    });
  }

  const beforeWarnings = new Set(previous.warnings.map((warning) => warning.code));
  for (const warning of next.warnings) {
    if (!beforeWarnings.has(warning.code)) {
      changes.push({ id: `warn-${warning.code}`, kind: 'warning', message: warning.message });
    }
  }

  return changes;
}

export function hasChanges(previous: Plan | null, next: Plan): boolean {
  return diffPlans(previous, next).length > 0;
}
