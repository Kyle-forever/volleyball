import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CHAT_HISTORY_SIZE,
  MESSAGE_LIMIT,
  listGameMessages,
  sendGameMessage,
  subscribeGameMessages,
  type GameMessage,
} from '../data/chat';
import type { Game } from '../data/games';
import { subscribeRefresh } from '../data/refreshBus';
import { formatRescheduleChatMessage, isRescheduleMessageBody } from '../domain/reschedule';

interface GameChatProps {
  game: Game | null;
  gameId: string;
  userId?: string;
  loading: boolean;
  cloud: boolean;
  onLogin: () => void;
}

export default function GameChat({ game, gameId, userId, loading, cloud, onLogin }: GameChatProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const joined = game?.registrations.some((player) => player.playerId === userId);
  useEffect(() => {
    heading.current?.focus();
  }, [gameId]);

  return (
    <section className="game-detail game-chat">
      <a className="game-detail-back" href={'#game=' + encodeURIComponent(gameId)}>
        ← 返回球局详情
      </a>
      <header className="game-chat-head">
        <h1 ref={heading} tabIndex={-1}>
          局内聊天
        </h1>
        {game && <p>{game.title}</p>}
      </header>
      {loading ? (
        <p>正在加载球局…</p>
      ) : !game ? (
        <p>这场球局已不在列表中。</p>
      ) : !cloud ? (
        <p>局内聊天需要连接云端。</p>
      ) : !userId ? (
        <button type="button" className="btn primary" onClick={onLogin}>
          登录查看聊天
        </button>
      ) : !joined ? (
        <p>加入这场球局后即可查看消息和发言。</p>
      ) : (
        <ChatRoom key={game.id + ':' + userId} game={game} userId={userId} />
      )}
    </section>
  );
}

function ChatRoom({ game, userId }: { game: Game; userId: string }) {
  const [messages, setMessages] = useState<GameMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sendError, setSendError] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const requestVersion = useRef(0);
  const busy = useRef(false);
  const players = new Map(game.registrations.map((player) => [player.playerId, player.name]));
  const gameId = game.id;

  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const latest = await listGameMessages(gameId);
      if (version !== requestVersion.current) return;
      setMessages(latest);
      setLoadError('');
    } catch (error) {
      if (version !== requestVersion.current) return;
      setLoadError(error instanceof Error ? error.message : '消息加载失败，请刷新重试。');
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [gameId]);

  useEffect(() => {
    const reload = () => {
      void refresh();
    };
    reload();
    const unsubscribe = subscribeGameMessages(gameId, reload);
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, 20_000);
    window.addEventListener('focus', reload);
    return () => {
      unsubscribe();
      window.clearInterval(poll);
      window.removeEventListener('focus', reload);
      requestVersion.current += 1;
    };
  }, [gameId, refresh]);

  useEffect(() => subscribeRefresh(() => refresh()), [refresh]);

  useEffect(() => {
    if (feed.current && followLatest.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !input.trim()) return;
    busy.current = true;
    setSending(true);
    setSendError('');
    try {
      await sendGameMessage(gameId, input);
      followLatest.current = true;
      setInput('');
      await refresh();
    } catch (error) {
      setSendError(error instanceof Error ? error.message : '消息发送失败，请重试。');
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return (
    <div className="game-chat-room">
      <div className="game-chat-toolbar">
        <span>最近 {CHAT_HISTORY_SIZE} 条 · 仅报名球友可见</span>
        <button type="button" className="btn" onClick={() => void refresh()}>
          刷新消息
        </button>
      </div>
      {loadError && (
        <p className="game-chat-error" role="alert">
          {loadError}
        </p>
      )}
      <div
        className="game-chat-feed"
        ref={feed}
        role="log"
        aria-label="局内聊天消息"
        aria-busy={loading}
        tabIndex={0}
        onScroll={(event) => {
          const box = event.currentTarget;
          followLatest.current = box.scrollHeight - box.scrollTop - box.clientHeight < 64;
        }}
      >
        {loading && <p>正在加载消息…</p>}
        {!loading && !loadError && !messages.length && <p>还没有消息。可以先说说在哪里集合。</p>}
        <ol>
          {messages.map((message) => {
            const own = message.sender_id === userId;
            if (isRescheduleMessageBody(message.body)) {
              const systemText = formatRescheduleChatMessage(message.body);
              if (!systemText) return null;
              return (
                <li key={message.id} className="game-chat-system">
                  <p>{systemText}</p>
                </li>
              );
            }
            return (
              <li key={message.id} className={own ? 'own-message' : undefined}>
                <div className="game-chat-message-meta">
                  <strong>{own ? '我' : (players.get(message.sender_id) ?? '球友')}</strong>
                  <time dateTime={message.created_at}>
                    {new Date(message.created_at).toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p>{message.body}</p>
              </li>
            );
          })}
        </ol>
      </div>
      <form className="game-chat-compose" onSubmit={(event) => void submit(event)}>
        <label className="field">
          发给同场球友
          <textarea
            rows={2}
            value={input}
            maxLength={MESSAGE_LIMIT}
            disabled={sending}
            onChange={(event) => setInput(event.target.value)}
          />
        </label>
        {sendError && (
          <p className="game-chat-error" role="alert">
            {sendError}
          </p>
        )}
        <button type="submit" className="btn primary" disabled={sending || loading || !input.trim()}>
          {sending ? '发送中…' : '发送消息'}
        </button>
      </form>
    </div>
  );
}
