import { POSITION_LABELS, VOLLEYBALL_SIGNUP_POSITIONS, type PositionId } from './types';
import type { SportId } from './sports';
import type { WeatherAssessment } from './weather';

export interface FeasibilityInput {
  sport: SportId;
  target: number;
  registrations: PositionId[][];
  indoor: boolean;
  weather: WeatherAssessment;
}

function matchPositions(prefs: PositionId[][], slots: PositionId[]): PositionId[] {
  const assigned = new Map<number, number>();
  function assign(slot: number, visited: Set<number>): boolean {
    return prefs.some((positions, player) => {
      if (visited.has(player) || !positions.includes(slots[slot])) return false;
      visited.add(player);
      const previous = assigned.get(player);
      if (previous !== undefined && !assign(previous, visited)) return false;
      assigned.set(player, slot);
      return true;
    });
  }
  return slots.filter((_, slot) => assign(slot, new Set()));
}

export function estimateFeasibility({ sport, target, registrations, indoor, weather }: FeasibilityInput) {
  const registered = registrations.length;
  const missing = Math.max(0, target - registered);
  const perRole = Math.max(1, Math.floor(target / 10));
  const priority: PositionId[] = ['setter', 'libero', 'receiver', 'outside', 'middle'];
  const slots =
    sport === 'volleyball'
      ? Array.from({ length: perRole }, () => priority)
          .flat()
          .slice(0, target)
      : [];
  const matched = matchPositions(registrations, slots);
  const gaps = slots.length
    ? VOLLEYBALL_SIGNUP_POSITIONS.flatMap((id) => {
        const need =
          slots.filter((slot) => slot === id).length - matched.filter((slot) => slot === id).length;
        return need > 0 ? [{ position: POSITION_LABELS[id], count: need }] : [];
      })
    : [];
  const weatherStatus = indoor ? '室内' : weather.window ? weather.verdict : '无预报';
  const weatherScore = indoor ? 1 : weather.window ? weather.score / 100 : 0.5;
  const headcountScore = Math.min(1, registered / Math.max(1, target));
  const rosterWeight = slots.length ? 0.65 : 0.8;
  const roleScore = slots.length ? matched.length / slots.length : 0;
  const weightedScore = Math.round(
    100 * (rosterWeight * headcountScore + 0.15 * roleScore + 0.2 * weatherScore),
  );
  const percent = weatherStatus === 'reschedule' ? Math.min(45, weightedScore) : weightedScore;

  return {
    sport,
    percent,
    registered,
    target,
    missing,
    positions: slots.length ? { covered: matched.length, required: slots.length, gaps } : null,
    weather: {
      status: weatherStatus,
      wind: indoor ? null : (weather.window?.maxWind ?? null),
      gust: indoor ? null : (weather.window?.maxGust ?? null),
      rain: indoor ? null : (weather.window?.maxPrecip ?? null),
    },
  };
}

export type FeasibilityEstimate = ReturnType<typeof estimateFeasibility>;
