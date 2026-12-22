import { describe, expect, it } from 'vitest';
import { lineupFromRow } from './lineups';

const player = {
  id: 'p1',
  name: '球友',
  skill: 3,
  positions: ['setter'],
  source: 'registration' as const,
};

describe('正式阵容：数据库行解析', () => {
  it('读取完整行并补齐默认发布人', () => {
    const snapshot = lineupFromRow({
      game_id: 'game-1',
      teams: [[player]],
      roster_ids: ['p1', 'p1'],
      published_by: 'host',
      publisher_name: '  ',
      published_at: '2026-12-22T09:00:00Z',
    });
    expect(snapshot).not.toBeNull();
    expect(snapshot?.publisherName).toBe('队长');
    expect(snapshot?.rosterIds).toEqual(['p1']);
  });

  it('缺字段或损坏的阵容行返回 null', () => {
    expect(lineupFromRow(null)).toBeNull();
    expect(lineupFromRow({ game_id: 'game-1' })).toBeNull();
    expect(
      lineupFromRow({
        game_id: 'game-1',
        teams: [],
        roster_ids: [],
        published_by: 'host',
        published_at: '2026-12-22T09:00:00Z',
      }),
    ).toBeNull();
  });
});
