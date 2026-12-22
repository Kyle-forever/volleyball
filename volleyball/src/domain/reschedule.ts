/**
 * 球局发布后的天气改期协商。
 *
 * 为了不新增数据库表，改期信息以带标记的局内消息记录在 game_messages 中：
 * 发起人创建投票、报名球友投票、发起人确认/取消都追加一条事件消息。
 * 解析时只信任消息的真实 sender_id，并且只有发起人能创建/确认/取消。
 */

export const RESCHEDULE_MARKER = '__YQJ_RESCHEDULE__';

export type RescheduleAction = 'create' | 'vote' | 'accept' | 'cancel';

export interface ReschedulePayload {
  action: RescheduleAction;
  pollId: string;
  originalStartsAt?: string;
  options?: string[];
  reason?: string;
  optionIndex?: number;
  startsAt?: string;
}

export interface RescheduleEventMessage {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

export type ReschedulePollStatus = 'open' | 'accepted' | 'cancelled';

export interface ReschedulePoll {
  id: string;
  hostId: string;
  createdAt: string;
  originalStartsAt: string;
  options: string[];
  reason: string;
  status: ReschedulePollStatus;
  decidedStartsAt: string | null;
  votes: Record<string, number>;
}

export interface RescheduleTally {
  byOption: number[];
  keepOriginal: number;
  votedCount: number;
}

const ACTIONS = new Set<RescheduleAction>(['create', 'vote', 'accept', 'cancel']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isRescheduleMessageBody(body: string): boolean {
  return body.startsWith(RESCHEDULE_MARKER);
}

/** 把事件压缩成一条短消息，确保不会超过 game_messages.body 的 500 字限制。 */
export function encodeRescheduleMessage(payload: ReschedulePayload): string {
  const compact: ReschedulePayload = {
    action: payload.action,
    pollId: payload.pollId,
  };
  if (payload.originalStartsAt) compact.originalStartsAt = payload.originalStartsAt;
  if (payload.options?.length) compact.options = payload.options.slice(0, 2);
  if (payload.reason?.trim()) compact.reason = payload.reason.trim().slice(0, 80);
  if (typeof payload.optionIndex === 'number') compact.optionIndex = payload.optionIndex;
  if (payload.startsAt) compact.startsAt = payload.startsAt;
  return RESCHEDULE_MARKER + JSON.stringify(compact);
}

export function decodeRescheduleMessage(body: string): ReschedulePayload | null {
  if (!isRescheduleMessageBody(body)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(body.slice(RESCHEDULE_MARKER.length));
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  if (!ACTIONS.has(raw.action as RescheduleAction)) return null;
  if (!nonEmptyString(raw.pollId)) return null;
  const action = raw.action as RescheduleAction;
  const payload: ReschedulePayload = { action, pollId: raw.pollId };

  if (action === 'create') {
    if (!nonEmptyString(raw.originalStartsAt)) return null;
    if (!Array.isArray(raw.options) || raw.options.length === 0 || raw.options.length > 2) return null;
    const options = raw.options.filter(nonEmptyString);
    if (options.length !== raw.options.length) return null;
    payload.originalStartsAt = raw.originalStartsAt;
    payload.options = [...new Set(options)];
    if (typeof raw.reason === 'string') payload.reason = raw.reason.slice(0, 80);
    return payload;
  }

  if (action === 'vote') {
    if (typeof raw.optionIndex !== 'number' || !Number.isInteger(raw.optionIndex) || raw.optionIndex < -1) return null;
    payload.optionIndex = raw.optionIndex;
    return payload;
  }

  if (action === 'accept') {
    if (typeof raw.optionIndex !== 'number' || !Number.isInteger(raw.optionIndex) || raw.optionIndex < 0) return null;
    if (!nonEmptyString(raw.startsAt)) return null;
    payload.optionIndex = raw.optionIndex;
    payload.startsAt = raw.startsAt;
    return payload;
  }

  return payload;
}

function sameInstant(a: string, b: string): boolean {
  const left = new Date(a).getTime();
  const right = new Date(b).getTime();
  return Number.isFinite(left) && left === right;
}

/**
 * 从消息记录还原投票。按时间顺序处理，同一球友多次投票时以最后一次为准。
 * voterIds 传入当前报名名单时，已退出球友的历史票会被忽略。
 */
export function parseReschedulePolls(
  messages: readonly RescheduleEventMessage[],
  hostId: string,
  currentStartsAt?: string,
  voterIds?: ReadonlySet<string>,
): ReschedulePoll[] {
  const sorted = [...messages].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const polls: ReschedulePoll[] = [];
  const byId = new Map<string, ReschedulePoll>();

  for (const message of sorted) {
    const payload = decodeRescheduleMessage(message.body);
    if (!payload) continue;

    if (payload.action === 'create') {
      if (message.sender_id !== hostId) continue;
      if (!payload.options?.length || !payload.originalStartsAt) continue;
      if (byId.has(payload.pollId)) continue;
      const poll: ReschedulePoll = {
        id: payload.pollId,
        hostId: message.sender_id,
        createdAt: message.created_at,
        originalStartsAt: payload.originalStartsAt,
        options: payload.options,
        reason: payload.reason ?? '',
        status: 'open',
        decidedStartsAt: null,
        votes: {},
      };
      polls.push(poll);
      byId.set(poll.id, poll);
      continue;
    }

    const poll = byId.get(payload.pollId);
    if (!poll || poll.status !== 'open') continue;

    if (payload.action === 'vote') {
      const index = payload.optionIndex;
      if (typeof index !== 'number' || index < -1 || index >= poll.options.length) continue;
      if (voterIds && !voterIds.has(message.sender_id)) continue;
      poll.votes[message.sender_id] = index;
      continue;
    }

    if (message.sender_id !== hostId) continue;

    if (payload.action === 'accept') {
      const index = payload.optionIndex;
      if (typeof index !== 'number' || index < 0 || index >= poll.options.length) continue;
      if (!payload.startsAt) continue;
      poll.status = 'accepted';
      poll.decidedStartsAt = payload.startsAt;
      continue;
    }

    if (payload.action === 'cancel') {
      poll.status = 'cancelled';
    }
  }

  // 即使“确认改期”的消息写入失败，只要球局时间已经改成某个候选时段，也视为已确认。
  if (currentStartsAt) {
    for (const poll of polls) {
      if (poll.status !== 'open' || sameInstant(poll.originalStartsAt, currentStartsAt)) continue;
      const matched = poll.options.find((option) => sameInstant(option, currentStartsAt));
      if (matched) {
        poll.status = 'accepted';
        poll.decidedStartsAt = matched;
      }
    }
  }

  return polls;
}

export function latestReschedulePoll(polls: readonly ReschedulePoll[]): ReschedulePoll | null {
  return polls.length ? polls[polls.length - 1] : null;
}

export function activeReschedulePoll(polls: readonly ReschedulePoll[]): ReschedulePoll | null {
  for (let index = polls.length - 1; index >= 0; index -= 1) {
    if (polls[index].status === 'open') return polls[index];
  }
  return null;
}

export function tallyRescheduleVotes(
  poll: ReschedulePoll,
  voterIds?: ReadonlySet<string>,
): RescheduleTally {
  const byOption = Array.from({ length: poll.options.length }, () => 0);
  let keepOriginal = 0;
  let votedCount = 0;
  for (const [userId, vote] of Object.entries(poll.votes)) {
    if (voterIds && !voterIds.has(userId)) continue;
    if (vote === -1) keepOriginal += 1;
    else if (Number.isInteger(vote) && vote >= 0 && vote < byOption.length) byOption[vote] += 1;
    else continue;
    votedCount += 1;
  }
  return { byOption, keepOriginal, votedCount };
}

export function formatRescheduleTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间待定';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** 局内聊天里显示的文字；投票动作本身不刷屏，返回 null 表示不在聊天中展示。 */
export function formatRescheduleChatMessage(body: string): string | null {
  const payload = decodeRescheduleMessage(body);
  if (!payload) return null;
  if (payload.action === 'create') {
    const options = (payload.options ?? []).map(formatRescheduleTime).join(' / ');
    const original = payload.originalStartsAt ? `（保留原时间：${formatRescheduleTime(payload.originalStartsAt)}）` : '';
    const reason = payload.reason ? `原因：${payload.reason}。` : '';
    return `【改期投票】建议改期到 ${options}${original}。${reason}请到球局详情页投票。`;
  }
  if (payload.action === 'accept') {
    return `【改期确认】球局已改期到 ${formatRescheduleTime(payload.startsAt ?? '')}，正式阵容已失效，等待发起人重新发布。`;
  }
  if (payload.action === 'cancel') {
    return '【改期投票】发起人已取消本次改期投票。';
  }
  return null;
}

export function newReschedulePollId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `poll-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
