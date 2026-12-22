import { dataMode, supabase, updateLocalGameStartTime, type Game } from './games';
import { sendGameMessage, subscribeGameMessages } from './chat';
import { clearLineup } from './lineups';
import {
  RESCHEDULE_MARKER,
  encodeRescheduleMessage,
  isRescheduleMessageBody,
  newReschedulePollId,
  type RescheduleEventMessage,
} from '../domain/reschedule';

const LOCAL_EVENT_PREFIX = 'yqj-reschedule-v1:';
const EVENT_FIELDS = 'id,sender_id,body,created_at';

function isLocal(): boolean {
  return !supabase || dataMode() === 'demo';
}

function localKey(gameId: string): string {
  return LOCAL_EVENT_PREFIX + gameId;
}

function localId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readLocalEvents(gameId: string): RescheduleEventMessage[] {
  try {
    const raw = localStorage.getItem(localKey(gameId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RescheduleEventMessage =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as RescheduleEventMessage).id === 'string' &&
        typeof (item as RescheduleEventMessage).sender_id === 'string' &&
        typeof (item as RescheduleEventMessage).body === 'string' &&
        typeof (item as RescheduleEventMessage).created_at === 'string',
    );
  } catch {
    return [];
  }
}

function writeLocalEvents(gameId: string, events: RescheduleEventMessage[]): void {
  try {
    localStorage.setItem(localKey(gameId), JSON.stringify(events.slice(-500)));
  } catch {
    /* 本地存储不可用时只影响刷新后的记录 */
  }
}

function appendLocalEvent(gameId: string, userId: string, body: string): void {
  const events = readLocalEvents(gameId);
  events.push({
    id: localId(),
    sender_id: userId,
    body,
    created_at: new Date().toISOString(),
  });
  writeLocalEvents(gameId, events);
}

function checkBodyLength(body: string): void {
  if (body.length > 500) throw new Error('改期信息过长，请缩短原因后重试。');
}

export async function listRescheduleMessages(gameId: string): Promise<RescheduleEventMessage[]> {
  if (isLocal()) {
    return readLocalEvents(gameId).filter((message) => isRescheduleMessageBody(message.body));
  }
  const { data, error } = await supabase!
    .from('game_messages')
    .select(EVENT_FIELDS)
    .eq('game_id', gameId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(500);
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') {
      throw new Error('改期投票暂未启用，请稍后重试。');
    }
    if (error.code === '42501') throw new Error('报名后才能查看改期投票。');
    throw new Error('改期信息加载失败，请刷新后重试。');
  }
  return ((data ?? []) as RescheduleEventMessage[]).filter((message) => isRescheduleMessageBody(message.body));
}

export function subscribeRescheduleMessages(gameId: string, refresh: () => void): () => void {
  if (isLocal()) {
    const key = localKey(gameId);
    const handler = (event: StorageEvent) => {
      if (event.key === key) refresh();
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }
  return subscribeGameMessages(gameId, refresh);
}

export async function createReschedulePoll(
  game: Game,
  userId: string,
  options: string[],
  reason: string,
): Promise<void> {
  if (!userId || userId !== game.hostId) throw new Error('只有球局发起人可以发起改期投票。');
  const unique = [...new Set(options.filter(Boolean))].slice(0, 2);
  if (unique.length === 0) throw new Error('暂无可用的改期时段。');
  const body = encodeRescheduleMessage({
    action: 'create',
    pollId: newReschedulePollId(),
    originalStartsAt: game.startsAt,
    options: unique,
    reason,
  });
  checkBodyLength(body);
  if (isLocal()) {
    appendLocalEvent(game.id, userId, body);
    return;
  }
  await sendGameMessage(game.id, body);
}

export async function voteReschedulePoll(
  gameId: string,
  userId: string,
  pollId: string,
  optionIndex: number,
): Promise<void> {
  if (!userId) throw new Error('请先登录再投票。');
  const body = encodeRescheduleMessage({ action: 'vote', pollId, optionIndex });
  if (isLocal()) {
    appendLocalEvent(gameId, userId, body);
    return;
  }
  await sendGameMessage(gameId, body);
}

export async function cancelReschedulePoll(game: Game, userId: string, pollId: string): Promise<void> {
  if (!userId || userId !== game.hostId) throw new Error('只有球局发起人可以取消改期投票。');
  const body = encodeRescheduleMessage({ action: 'cancel', pollId });
  if (isLocal()) {
    appendLocalEvent(game.id, userId, body);
    return;
  }
  await sendGameMessage(game.id, body);
}

export async function confirmReschedule(
  game: Game,
  userId: string,
  pollId: string,
  optionIndex: number,
  startsAt: string,
): Promise<void> {
  if (!userId || userId !== game.hostId) throw new Error('只有球局发起人可以确认改期。');
  const target = new Date(startsAt);
  if (Number.isNaN(target.getTime())) throw new Error('改期时间无效。');
  const body = encodeRescheduleMessage({ action: 'accept', pollId, optionIndex, startsAt });
  checkBodyLength(body);

  if (isLocal()) {
    updateLocalGameStartTime(game.id, startsAt);
    await clearLineup(game.id);
    appendLocalEvent(game.id, userId, body);
    return;
  }

  const { data: userData, error: userError } = await supabase!.auth.getUser();
  if (userError || !userData.user) throw new Error('请先登录再确认改期。');
  const { data: updated, error: updateError } = await supabase!
    .from('games')
    .update({ starts_at: target.toISOString() })
    .eq('id', game.id)
    .eq('host_id', userData.user.id)
    .select('id')
    .maybeSingle();
  if (updateError) throw new Error('改期失败：' + updateError.message);
  if (!updated) throw new Error('只有球局发起人可以确认改期。');
  await clearLineup(game.id);
  try {
    await sendGameMessage(game.id, body);
  } catch {
    // 时间已经更新；面板会根据 games.starts_at 识别为已确认，这里不因通知失败回滚。
  }
}

export { RESCHEDULE_MARKER };
