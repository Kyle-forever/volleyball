import { COURTS, VOLLEYBALL_SIGNUP_POSITIONS, type CourtId, type PositionId } from './types';
import type { SportId } from './sports';

const COURT_IDS = new Set<string>(COURTS.map((court) => court.id));
const SIGNUP_POSITIONS = new Set<string>(VOLLEYBALL_SIGNUP_POSITIONS);

export interface GameEditInput {
  startsAt: string;
  venue: string;
  indoor: boolean;
  courtIds: CourtId[];
}

/** 房主修改球局时间、地点时的前端校验；返回 null 表示通过。 */
export function validateGameEdit(input: GameEditInput, sport: SportId = 'volleyball'): string | null {
  if (!input.startsAt.trim() || Number.isNaN(new Date(input.startsAt).getTime())) {
    return '请选择有效的开始时间';
  }
  if (input.venue.trim().length > 80) return '地点最多填写 80 个字';
  if (sport !== 'volleyball' && !input.venue.trim()) return '请填写具体地点';
  if (
    input.courtIds.length < 1 ||
    input.courtIds.length > 3 ||
    input.courtIds.some((id) => !COURT_IDS.has(id)) ||
    new Set(input.courtIds).size !== input.courtIds.length
  ) {
    return '请选择 1-3 块不同的有效场地';
  }
  return null;
}

export function normalizeMyPositions(positions: readonly PositionId[]): PositionId[] {
  const seen = new Set<PositionId>();
  return positions.filter((position) => {
    if (!SIGNUP_POSITIONS.has(position) || seen.has(position)) return false;
    seen.add(position);
    return true;
  });
}

/** 已报名球友修改自己的排球位置：至少保留 1 个，最多 6 个且不能重复。 */
export function validateMyPositions(positions: readonly PositionId[]): string | null {
  if (positions.length < 1) return '请至少选择 1 个位置';
  if (positions.length > VOLLEYBALL_SIGNUP_POSITIONS.length) return '最多选择 6 个位置';
  if (positions.some((position) => !SIGNUP_POSITIONS.has(position))) return '包含无效的排球位置';
  if (new Set(positions).size !== positions.length) return '请选择不同的排球位置';
  return null;
}
