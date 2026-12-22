import type { PlayerInput, Plan, TeamAssignment, PositionId } from './types';
import { averageSkill, roleCounts, hashSignature } from './plan';

type Roster = PlayerInput[];
export function gaps(players: Roster) {
  const setters = players.filter((p) => p.positions.includes('setter'));
  const defense = players.filter((p) => p.positions.includes('receiver') || p.positions.includes('libero'));
  const result: string[] = [];
  if (!setters.length) result.push('二传');
  if (!defense.some((d) => !setters.length || setters.some((s) => s.id !== d.id))) result.push('一传 / 自由人');
  return result;
}

export function applyTeams(plan: Plan, rosters: Roster[]): Plan {
  const teams = plan.teams.map((team, i) => ({
    ...team,
    players: rosters[i],
    averageSkill: Number(averageSkill(rosters[i]).toFixed(1)),
    roleCounts: roleCounts(rosters[i]),
  }));
  const reasons = [...plan.reasons];
  reasons[3] = '当前分队 · ' + teams.map((t) => t.label + '平均 ' + t.averageSkill).join('，');
  return {
    ...plan,
    teams,
    reasons,
    signature: hashSignature(JSON.stringify(rosters.map((r) => r.map((p) => [p.id, p.skill])))),
  };
}

export function swap(teams: TeamAssignment[], a: string, b: string) {
  const rows = teams.map((t) => t.players.slice());
  const left = rows.find((r) => r.some((p) => p.id === a)),
    right = rows.find((r) => r.some((p) => p.id === b));
  if (left && right) {
    const i = left.findIndex((p) => p.id === a),
      j = right.findIndex((p) => p.id === b);
    [left[i], right[j]] = [right[j], left[i]];
  }
  return rows;
}

export function changePlayerPosition(teams: TeamAssignment[], playerId: string, position: PositionId): Roster[] {
  return teams.map((team) =>
    team.players.map((player) => (player.id === playerId ? { ...player, positions: [position] } : player)),
  );
}

export function shuffle(teams: TeamAssignment[]) {
  const pool = teams.flatMap((t) => t.players);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const rows = teams.map((t) => pool.splice(0, t.players.length));
  if (rows.every((r, i) => r.every((p) => teams[i].players.includes(p))) && rows[0]?.length && rows[1]?.length) {
    [rows[0][0], rows[1][0]] = [rows[1][0], rows[0][0]];
  }
  return rows;
}

// 每次只接受降低两队综合代价的交换，保留队伍人数和原赛程。
export function balance(teams: TeamAssignment[]) {
  const rows = teams.map((t) => t.players.slice());
  const mean = averageSkill(rows.flat());
  const cost = (r: Roster) => (averageSkill(r) - mean) ** 2 + 0.45 * gaps(r).length;
  for (let pass = 0; pass < 12; pass++) {
    let best = 0.00001,
      move: (() => void) | undefined;
    rows.forEach((a, i) =>
      rows.slice(i + 1).forEach((b) => {
        const before = cost(a) + cost(b);
        a.forEach((_, m) =>
          b.forEach((_, n) => {
            const change = () => {
              [a[m], b[n]] = [b[n], a[m]];
            };
            change();
            const delta = before - cost(a) - cost(b);
            change();
            if (delta > best) {
              best = delta;
              move = change;
            }
          }),
        );
      }),
    );
    if (!move) break;
    move();
  }
  return rows;
}

// 从后排到前排沿周边依次布点。另一侧旋转 180°，小场保留空位。
export function spots(count: number, step: number) {
  const paths: number[][] = [
    [],
    [1],
    [1, 4],
    [0, 2, 4],
    [0, 2, 5, 3],
    [0, 1, 2, 5, 3],
    [0, 1, 2, 5, 4, 3],
    [0, 1, 2, 3, 7, 6, 4],
    [0, 1, 2, 3, 7, 6, 5, 4],
  ];
  const path = paths[count] ?? Array.from({ length: count }, (_, i) => i);
  return path.map((_, i) => path[(i + step) % count]);
}
export function suggestedRoles(players: Roster): PositionId[] {
  const roles = players.map((p) => p.positions[0] ?? 'flexible');
  const setter = players.findIndex(
    (p) =>
      p.positions.includes('setter') &&
      players.some((d) => d !== p && (d.positions.includes('receiver') || d.positions.includes('libero'))),
  );
  const index = setter < 0 ? players.findIndex((p) => p.positions.includes('setter')) : setter;
  if (index >= 0) roles[index] = 'setter';
  const defense = players.findIndex(
    (p, i) => i !== index && (p.positions.includes('receiver') || p.positions.includes('libero')),
  );
  if (defense >= 0) roles[defense] = players[defense].positions.includes('libero') ? 'libero' : 'receiver';
  // 只为未指定职责的人建议空缺位置，缺位提示仍以原始偏好为准。
  const order: PositionId[] = ['setter', 'receiver', 'outside', 'middle', 'opposite', 'libero'];
  const vacant = order.filter((role) => !roles.includes(role));
  return roles.map((role) => (role === 'flexible' ? (vacant.shift() ?? 'flexible') : role));
}

const ZONE_BY_PATH_INDEX = [4, 3, 2, 1, 6, 5] as const;
const PATH_INDEX_BY_ZONE: Record<number, number> = { 1: 3, 2: 2, 3: 1, 4: 0, 5: 5, 6: 4 };

/**
 * 标准六人排球场的初始站位顺序。
 *
 * 返回值是 TacticalCourt 使用的“路径索引”：每个球员下标对应一个路径位置，
 * 再由 spots(6, step) 换算成 1-6 号位。规则来自排球阵型：
 * - 主攻优先 4 号位；
 * - 有副攻时：副攻 3、二传 2、接应 1；没有副攻但有接应时：二传 3、接应 2；
 * - 一传 / 自由人只安排在后排 1 / 5 / 6，自由人优先 6，其次 5；
 * - 不足 6 人时，未被占用的号位保持为空缺。
 */
export function courtOrder(players: Roster, capacity = 6): number[] {
  if (capacity !== 6) return Array.from({ length: capacity }, (_, index) => index);

  const roles = suggestedRoles(players);
  const assigned = new Map<number, number>();
  const taken = new Set<number>();
  const place = (index: number, zone: number): boolean => {
    if (index < 0 || index >= players.length || assigned.has(index) || taken.has(zone)) return false;
    assigned.set(index, zone);
    taken.add(zone);
    return true;
  };
  const indicesByRole = (role: PositionId) =>
    roles.map((item, index) => (item === role ? index : -1)).filter((index) => index >= 0);
  const outside = indicesByRole('outside');
  const middle = indicesByRole('middle');
  const setter = indicesByRole('setter');
  const opposite = indicesByRole('opposite');
  const libero = indicesByRole('libero');
  const receiver = indicesByRole('receiver');
  const hasMiddle = middle.length > 0;
  const hasOpposite = opposite.length > 0;

  // 主攻固定在 4 号位；多余的边攻手再按剩余号位补位。
  place(outside[0] ?? -1, 4);
  if (hasMiddle) {
    place(middle[0] ?? -1, 3);
    place(setter[0] ?? -1, 2);
    place(opposite[0] ?? -1, 1);
  } else if (hasOpposite) {
    place(setter[0] ?? -1, 3);
    place(opposite[0] ?? -1, 2);
  } else {
    place(setter[0] ?? -1, 3);
  }

  // 自由人优先 6 号位，一传优先 5 号位，剩余防守球员落到 1 号位。
  for (const [indices, zones] of [
    [libero, [6, 5, 1]],
    [receiver, [5, 6, 1]],
  ] as const) {
    for (const index of indices) {
      for (const zone of zones) {
        if (place(index, zone)) break;
      }
    }
  }

  // 其余球员补入剩余号位（后排优先），没有主攻时 4 号位保持空缺。
  const fillOrder = [1, 5, 6, 2, 3, 4];
  for (let index = 0; index < players.length; index += 1) {
    if (assigned.has(index)) continue;
    const zone = fillOrder.find((item) => !taken.has(item));
    if (zone !== undefined) place(index, zone);
  }

  const remaining = [...fillOrder, ...ZONE_BY_PATH_INDEX].filter(
    (zone, index, list) => list.indexOf(zone) === index && !taken.has(zone),
  );
  return Array.from({ length: 6 }, (_, index) => {
    const zone = assigned.get(index) ?? remaining.shift() ?? 1;
    return PATH_INDEX_BY_ZONE[zone] ?? 0;
  });
}
