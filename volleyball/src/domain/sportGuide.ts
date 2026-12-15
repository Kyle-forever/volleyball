import type { Game, SessionUser } from '../data/games';
import { estimateFeasibility } from './feasibility';
import { assessWeather, sliceWindow, type HourlySeries } from './weather';
import { POSITION_LABELS } from './types';

export function pickGame(games: Game[], user: SessionUser | null, series: HourlySeries | null, now: number) {
  const candidates = games.flatMap((game) => {
    const start = Date.parse(game.startsAt);
    const joined = !!user && (game.hostId === user.id || game.registrations.some((p) => p.playerId === user.id));
    if (
      (game.sport ?? 'volleyball') !== 'volleyball' ||
      !(start > now) ||
      !(game.status === 'open' || (joined && game.status === 'full')) ||
      (!joined && game.registrations.length >= game.maxPlayers)
    )
      return [];
    const weather = assessWeather(
      series && !game.indoor ? sliceWindow(series, game.startsAt, game.durationMin ?? 120) : null,
      'volleyball',
    );
    const input = {
      sport: 'volleyball' as const,
      target: game.maxPlayers,
      indoor: !!game.indoor,
      weather,
      registrations: game.registrations.map((p) =>
        p.positions?.length ? p.positions : p.position ? [p.position] : [],
      ),
    };
    const estimate = estimateFeasibility(input);
    const match =
      !joined &&
      user?.preferredPositions?.find(
        (role) =>
          (estimateFeasibility({ ...input, registrations: [...input.registrations, [role]] }).positions?.covered ?? 0) >
          (estimate.positions?.covered ?? 0),
      );
    const risk = game.indoor
      ? 0
      : !weather.window
        ? 1
        : weather.verdict === 'reschedule'
          ? 3
          : weather.verdict === 'caution'
            ? 2
            : 0;
    return [{ game, joined, start, risk, weather, estimate, role: match ? POSITION_LABELS[match] : '' }];
  });
  return candidates.sort(
    (a, b) =>
      Number(b.joined) - Number(a.joined) ||
      (a.joined ? a.start - b.start : a.risk - b.risk || Number(!!b.role) - Number(!!a.role) || a.start - b.start),
  )[0];
}

export function nextOutdoorTime(series: HourlySeries | null, duration: number, now: number) {
  if (!series) return;
  return series.time.find((time) => {
    const start = new Date(time);
    if (!(+start >= now + 3600000) || start.getHours() < 8 || start.getHours() * 60 + duration > 22 * 60) return false;
    const window = sliceWindow(series, time, duration);
    return (
      window &&
      window.samples.length >= Math.ceil(duration / 60) &&
      assessWeather(window, 'volleyball').verdict === 'good'
    );
  });
}
