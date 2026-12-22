import { dataMode, supabase } from './games';
import { parseLineupTeams, type LineupSnapshot } from '../domain/lineup';

const DEMO_LINEUP_KEY = 'yqj-demo-lineups-v1';
const LINEUP_FIELDS = 'game_id,teams,roster_ids,published_by,publisher_name,published_at';

interface LineupRow {
  game_id?: unknown;
  teams?: unknown;
  roster_ids?: unknown;
  published_by?: unknown;
  publisher_name?: unknown;
  published_at?: unknown;
}

function isLocal(): boolean {
  return !supabase || dataMode() === 'demo';
}

function lineupError(error: { code?: string }, fallback: string): Error {
  if (error.code === 'PGRST205' || error.code === '42P01') {
    return new Error('正式阵容同步尚未启用，请在 Supabase 执行最新迁移后重试。');
  }
  if (error.code === '42501') return new Error('只有已报名球友或球局发起人可以发布正式阵容。');
  return new Error(fallback);
}

/** 把数据库行或本地存储对象转成快照；字段不完整或阵容损坏时返回 null。 */
export function lineupFromRow(raw: unknown): LineupSnapshot | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const row = raw as LineupRow;
  if (typeof row.game_id !== 'string' || !row.game_id) return null;
  if (typeof row.published_by !== 'string' || !row.published_by) return null;
  if (typeof row.published_at !== 'string' || !row.published_at) return null;
  if (!Array.isArray(row.roster_ids) || !row.roster_ids.every((id) => typeof id === 'string' && id)) return null;
  const teams = parseLineupTeams(row.teams);
  if (!teams) return null;
  return {
    gameId: row.game_id,
    teams,
    rosterIds: [...new Set(row.roster_ids as string[])],
    publishedBy: row.published_by,
    publisherName: typeof row.publisher_name === 'string' && row.publisher_name.trim() ? row.publisher_name : '队长',
    publishedAt: row.published_at,
  };
}

function toRow(snapshot: LineupSnapshot) {
  return {
    game_id: snapshot.gameId,
    teams: snapshot.teams,
    roster_ids: snapshot.rosterIds,
    published_by: snapshot.publishedBy,
    publisher_name: snapshot.publisherName,
    published_at: snapshot.publishedAt,
  };
}

function readDemoLineups(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(DEMO_LINEUP_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function fetchLineup(gameId: string): Promise<LineupSnapshot | null> {
  if (isLocal()) {
    const store = readDemoLineups();
    const snapshot = lineupFromRow(store[gameId]);
    return snapshot ? { ...snapshot, gameId } : null;
  }
  const { data, error } = await supabase!
    .from('game_lineups')
    .select(LINEUP_FIELDS)
    .eq('game_id', gameId)
    .maybeSingle();
  if (error) throw lineupError(error, '正式阵容加载失败，请刷新重试。');
  return data ? lineupFromRow(data) : null;
}

export async function publishLineup(snapshot: LineupSnapshot): Promise<LineupSnapshot> {
  if (isLocal()) {
    const store = readDemoLineups();
    store[snapshot.gameId] = toRow(snapshot);
    try {
      localStorage.setItem(DEMO_LINEUP_KEY, JSON.stringify(store));
    } catch {
      /* 本地存储不可用时仍返回当前快照，页面内状态保持 */
    }
    return snapshot;
  }
  const { data, error } = await supabase!
    .from('game_lineups')
    .upsert(toRow(snapshot), { onConflict: 'game_id' })
    .select(LINEUP_FIELDS)
    .single();
  if (error) throw lineupError(error, '正式阵容发布失败，请重试。');
  return lineupFromRow(data) ?? snapshot;
}

/** 改期后清除正式阵容，让所有人回到按最新时间重算的自动分队。 */
export async function clearLineup(gameId: string): Promise<void> {
  if (isLocal()) {
    const store = readDemoLineups();
    if (Object.prototype.hasOwnProperty.call(store, gameId)) {
      delete store[gameId];
      try {
        localStorage.setItem(DEMO_LINEUP_KEY, JSON.stringify(store));
      } catch {
        /* 本地存储不可用时忽略即可 */
      }
    }
    return;
  }
  const { error } = await supabase!.from('game_lineups').delete().eq('game_id', gameId);
  if (error?.code === 'PGRST205' || error?.code === '42P01') return;
  if (error) throw lineupError(error, '正式阵容清除失败，请刷新后重试。');
}

export function subscribeLineup(gameId: string, refresh: () => void): () => void {
  if (isLocal()) {
    const handler = (event: StorageEvent) => {
      if (event.key === DEMO_LINEUP_KEY) refresh();
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }
  const client = supabase!;
  const channel = client
    .channel('game-lineup:' + gameId)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'game_lineups',
        filter: 'game_id=eq.' + gameId,
      },
      refresh,
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') refresh();
    });
  return () => {
    void client.removeChannel(channel);
  };
}
