import { useState } from 'react';
import type { GameManagementAction } from '../data/gameManagement';
import type { Game } from '../data/games';

interface GameManagementProps {
  game: Game;
  manage: (action: GameManagementAction) => Promise<void>;
}

export function GameManagement({ game, manage }: GameManagementProps) {
  const [selectedId, setSelectedId] = useState('');
  const [pending, setPending] = useState<GameManagementAction['type'] | null>(null);
  const candidates = game.registrations.filter((member) => member.playerId !== game.hostId);
  const selected = candidates.find((member) => member.playerId === selectedId);

  async function apply(action: GameManagementAction, confirmation: string) {
    if (pending || !window.confirm(confirmation)) return;
    setPending(action.type);
    try {
      await manage(action);
    } finally {
      setPending(null);
    }
  }

  return (
    <details className="game-management">
      <summary>管理球局</summary>
      <div className="game-management-content">
        {candidates.length > 0 ? (
          <label className="field">
            选择球友
            <select
              disabled={Boolean(pending)}
              value={selected ? selectedId : ''}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              <option value="">请选择</option>
              {candidates.map((member) => (
                <option key={member.playerId} value={member.playerId}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>有其他球友报名后，就可以移出球友或转让房主。</p>
        )}
        <div className="game-management-actions">
          <button
            type="button"
            className="btn"
            disabled={!selected || Boolean(pending)}
            onClick={() => {
              if (selected)
                void apply(
                  { type: 'transfer', playerId: selected.playerId },
                  '把房主转让给「' + selected.name + '」？转让后，你将失去本场球局的管理权限。',
                );
            }}
          >
            {pending === 'transfer' ? '正在转让…' : '转让房主'}
          </button>
          <button
            type="button"
            className="btn game-management-danger"
            disabled={!selected || Boolean(pending)}
            onClick={() => {
              if (selected)
                void apply(
                  { type: 'kick', playerId: selected.playerId },
                  '把「' + selected.name + '」移出这场球局？对方将无法再次报名本场。',
                );
            }}
          >
            {pending === 'kick' ? '正在移出…' : '踢出成员'}
          </button>
        </div>
        <button
          type="button"
          className="btn game-management-danger game-management-disband"
          disabled={Boolean(pending)}
          onClick={() =>
            void apply(
              { type: 'disband' },
              '解散「' + game.title + '」？球局将关闭报名和聊天，并从球局列表移除。',
            )
          }
        >
          {pending === 'disband' ? '正在解散…' : '解散球局'}
        </button>
      </div>
    </details>
  );
}
