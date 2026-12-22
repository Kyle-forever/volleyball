import { describe, expect, it } from 'vitest';
import {
  RESCHEDULE_MARKER,
  activeReschedulePoll,
  decodeRescheduleMessage,
  encodeRescheduleMessage,
  formatRescheduleChatMessage,
  parseReschedulePolls,
  tallyRescheduleVotes,
  type RescheduleEventMessage,
} from './reschedule';

const HOST = 'host';
const A = 'player-a';
const B = 'player-b';
const OPTION_A = '2026-12-25T18:00:00';
const OPTION_B = '2026-12-26T18:00:00';

function event(id: string, sender: string, body: string, minute: number): RescheduleEventMessage {
  return {
    id,
    sender_id: sender,
    body,
    created_at: `2026-12-22T10:${String(minute).padStart(2, '0')}:00Z`,
  };
}

function createMessage(reason = '预报有雨，场地湿滑'): string {
  return encodeRescheduleMessage({
    action: 'create',
    pollId: 'poll-1',
    originalStartsAt: '2026-12-24T18:00:00',
    options: [OPTION_A, OPTION_B],
    reason,
  });
}

describe('改期事件编码', () => {
  it('编码后的标记消息可解码，且投票动作不进入聊天正文', () => {
    const encoded = createMessage();
    expect(encoded.startsWith(RESCHEDULE_MARKER)).toBe(true);
    expect(encoded.length).toBeLessThan(500);
    expect(decodeRescheduleMessage(encoded)?.options).toEqual([OPTION_A, OPTION_B]);
    expect(formatRescheduleChatMessage(encoded)).toContain('改期投票');

    const vote = encodeRescheduleMessage({ action: 'vote', pollId: 'poll-1', optionIndex: 0 });
    expect(decodeRescheduleMessage(vote)).toEqual({ action: 'vote', pollId: 'poll-1', optionIndex: 0 });
    expect(formatRescheduleChatMessage(vote)).toBeNull();
  });

  it('非发起人的创建消息与伪造字段会被忽略', () => {
    const fakeCreate = event('m1', A, createMessage(), 0);
    expect(parseReschedulePolls([fakeCreate], HOST)).toEqual([]);
    expect(decodeRescheduleMessage(RESCHEDULE_MARKER + '{"action":"vote","pollId":"p"}')).toBeNull();
    expect(decodeRescheduleMessage('普通聊天消息')).toBeNull();
  });
});

describe('改期投票解析', () => {
  it('同一球友后投票覆盖前票，发起人确认后状态变为 accepted', () => {
    const messages = [
      event('m1', HOST, createMessage(), 0),
      event('m2', A, encodeRescheduleMessage({ action: 'vote', pollId: 'poll-1', optionIndex: 0 }), 1),
      event('m3', B, encodeRescheduleMessage({ action: 'vote', pollId: 'poll-1', optionIndex: 1 }), 2),
      event('m4', A, encodeRescheduleMessage({ action: 'vote', pollId: 'poll-1', optionIndex: -1 }), 3),
    ];
    const open = activeReschedulePoll(parseReschedulePolls(messages, HOST));
    expect(open?.options).toEqual([OPTION_A, OPTION_B]);
    expect(open?.votes).toEqual({ [A]: -1, [B]: 1 });
    expect(tallyRescheduleVotes(open!)).toEqual({ byOption: [0, 1], keepOriginal: 1, votedCount: 2 });

    const accepted = parseReschedulePolls(
      [
        ...messages,
        event(
          'm5',
          HOST,
          encodeRescheduleMessage({
            action: 'accept',
            pollId: 'poll-1',
            optionIndex: 1,
            startsAt: OPTION_B,
          }),
          4,
        ),
      ],
      HOST,
    );
    expect(accepted[0]?.status).toBe('accepted');
    expect(accepted[0]?.decidedStartsAt).toBe(OPTION_B);
    expect(activeReschedulePoll(accepted)).toBeNull();
  });

  it('球局时间已改成候选时段时，即使确认消息缺失也视为已确认', () => {
    const polls = parseReschedulePolls([event('m1', HOST, createMessage(), 0)], HOST, OPTION_A);
    expect(polls[0]?.status).toBe('accepted');
    expect(polls[0]?.decidedStartsAt).toBe(OPTION_A);
  });

  it('取消后不再统计，且已退出球友的历史票会被忽略', () => {
    const messages = [
      event('m1', HOST, createMessage(), 0),
      event('m2', A, encodeRescheduleMessage({ action: 'vote', pollId: 'poll-1', optionIndex: 0 }), 1),
      event('m3', HOST, encodeRescheduleMessage({ action: 'cancel', pollId: 'poll-1' }), 2),
    ];
    const polls = parseReschedulePolls(messages, HOST);
    expect(polls[0]?.status).toBe('cancelled');
    expect(activeReschedulePoll(polls)).toBeNull();

    const open = parseReschedulePolls(
      [
        event('m1', HOST, createMessage(), 0),
        event('m2', A, encodeRescheduleMessage({ action: 'vote', pollId: 'poll-1', optionIndex: 0 }), 1),
      ],
      HOST,
      undefined,
      new Set([B]),
    );
    expect(open[0]?.votes).toEqual({});
  });
});
