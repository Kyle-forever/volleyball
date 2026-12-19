import { useState } from 'react';
import type { Game } from '../data/games';
import { createDefaultDraft } from '../domain/draft';
import { applyTeams } from '../domain/court';
import { buildPlan } from '../domain/plan';
import type { PlayerInput } from '../domain/types';
import { TacticalCourt } from './TacticalCourt';

export function RegisteredCourt({ game }: { game: Game }) {
  const [{ draft, base }] = useState(() => {
    const courtIds = game.courtIds?.length ? game.courtIds : [game.court];
    const draft = {
      ...createDefaultDraft(),
      sport: 'volleyball' as const,
      startsAt: game.startsAt,
      durationMin: game.durationMin ?? 120,
      courtIds,
      maxCourts: courtIds.length,
      targetPlayers: game.registrations.length,
    };
    const players: PlayerInput[] = game.registrations.map((r, i) => ({
      id: r.playerId || 'reg-' + i,
      name: r.name,
      source: 'registration',
      skill: r.skillLevel === 'advanced' ? 4 : r.skillLevel === 'newbie' ? 2 : 3,
      positions: r.positions?.length ? r.positions : [r.position ?? 'flexible'],
    }));
    return { draft, base: buildPlan({ draft, players }) };
  });
  const [plan, setPlan] = useState(base);
  return <TacticalCourt plan={plan} draft={draft} onEdit={(rows) => setPlan(rows ? applyTeams(base, rows) : base)} />;
}
