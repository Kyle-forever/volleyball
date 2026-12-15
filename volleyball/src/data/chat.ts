import { supabase } from './games';

export interface GameMessage {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

const MESSAGE_FIELDS = 'id,sender_id,body,created_at';
export const MESSAGE_LIMIT = 500;
export const CHAT_HISTORY_SIZE = 100;

function chatError(error: { code: string }, fallback: string): Error {
  if (error.code === 'PGRST205' || error.code === '42P01') {
    return new Error('聊天暂未启用，请联系管理员。');
  }
  if (error.code === '42501') return new Error('报名后才能参与局内聊天。');
  return new Error(fallback);
}

export async function listGameMessages(gameId: string): Promise<GameMessage[]> {
  if (!supabase) throw new Error('聊天需要连接云端。');
  const { data, error } = await supabase
    .from('game_messages')
    .select(MESSAGE_FIELDS)
    .eq('game_id', gameId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(CHAT_HISTORY_SIZE);
  if (error) throw chatError(error, '消息加载失败，请刷新重试。');
  return (data ?? []).reverse();
}

export async function sendGameMessage(gameId: string, input: string): Promise<GameMessage> {
  const body = input.trim();
  if (!body || body.length > MESSAGE_LIMIT) throw new Error('消息须为 1–500 字。');
  if (!supabase) throw new Error('聊天需要连接云端。');
  const { data, error } = await supabase
    .from('game_messages')
    .insert({ game_id: gameId, body }, { defaultToNull: false })
    .select(MESSAGE_FIELDS)
    .single();
  if (error) throw chatError(error, '消息发送失败，请重试。');
  return data;
}

export function subscribeGameMessages(gameId: string, refresh: () => void): () => void {
  const client = supabase;
  if (!client) return () => undefined;
  const channel = client
    .channel('game-chat:' + gameId)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'game_messages',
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
