import { describe, expect, it } from 'vitest';
import { diagnoseGame, suggestFillCandidates, type FillCandidate, type FillGameInput } from './smartFill';

const startsAt = '2026-12-16T19:30';
const game: FillGameInput = {
  id: 'g1',
  sport: 'volleyball',
  startsAt,
  status: 'open',
  maxPlayers: 10,
  hostId: 'host',
  registrations: [
    { playerId: 'p1', positions: ['setter'], skillLevel: 'newbie' },
    { playerId: 'p2', positions: ['libero'], skillLevel: 'casual' },
    { playerId: 'p3', positions: ['receiver'], skillLevel: 'casual' },
  ],
};

function candidate(id: string, patch: Partial<FillCandidate> = {}): FillCandidate {
  return {
    id,
    username: id,
    nickname: id,
    avatarUrl: null,
    skillLevel: 'casual',
    preferredPositions: ['setter'],
    availabilitySlots: ['2-evening'],
    acceptsGameInvites: true,
    relation: 'community',
    pastActivityStarts: [],
    ...patch,
  };
}

describe('智能补人匹配', () => {
  it('计算缺人数和位置缺口', () => {
    const diagnosis = diagnoseGame(game);
    expect(diagnosis.missing).toBe(7);
    expect(diagnosis.positionGaps.find((gap) => gap.position === 'setter')?.count).toBeGreaterThan(0);
    expect(diagnosis.positionGaps.find((gap) => gap.position === 'middle')?.count).toBe(1);
  });

  it('好友+位置+明确可约时段得分最高并给出依据', () => {
    const suggestions = suggestFillCandidates(
      {
        game,
        candidates: [
          candidate('friend', { relation: 'friend' }),
          candidate('other', { preferredPositions: ['outside'] }),
        ],
      },
      new Date('2026-12-16T08:00'),
    );
    expect(suggestions[0].candidate.id).toBe('friend');
    expect(suggestions[0].tier).toBe('high');
    expect(suggestions[0].recommendedPosition).toBe('setter');
    expect(suggestions[0].reasons.join('')).toContain('好友优先');
    expect(suggestions[0].reasons.join('')).toContain('已标记可约');
  });

  it('历史活跃时段只给弱参考，不冒充明确有空', () => {
    const [suggestion] = suggestFillCandidates(
      {
        game,
        candidates: [candidate('history', { availabilitySlots: [], pastActivityStarts: ['2026-12-09T20:00'] })],
      },
      new Date('2026-12-16T08:00'),
    );
    expect(suggestion.reasons.join('')).toContain('历史参考');
    expect(suggestion.reasons.join('')).not.toContain('已标记可约');
    expect(suggestion.score).toBeLessThan(60);
  });

  it('排除未开启接邀请、已报名和已开局的球局', () => {
    const suggestions = suggestFillCandidates(
      {
        game,
        candidates: [candidate('optout', { acceptsGameInvites: false }), candidate('p1'), candidate('ok')],
      },
      new Date('2026-12-16T08:00'),
    );
    expect(suggestions.map((item) => item.candidate.id)).toEqual(['ok']);
    expect(suggestFillCandidates({ game: { ...game, status: 'finished' }, candidates: [candidate('ok')] })).toEqual([]);
    expect(suggestFillCandidates({ game: { ...game, maxPlayers: 3 }, candidates: [candidate('ok')] })).toEqual([]);
  });

  it('非排球运动首版不推荐', () => {
    expect(
      suggestFillCandidates({
        game: { ...game, sport: 'basketball' },
        candidates: [candidate('ok')],
      }),
    ).toEqual([]);
  });
});
