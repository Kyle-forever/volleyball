import { useEffect, useState } from 'react';
import type { GameManagementAction } from '../data/gameManagement';
import type { Game } from '../data/games';
import { validateGameEdit } from '../domain/gameEdit';
import { COURTS, type CourtId } from '../domain/types';

interface GameManagementProps {
  game: Game;
  manage: (action: GameManagementAction) => Promise<void>;
}

export function GameManagement({ game, manage }: GameManagementProps) {
  const [selectedId, setSelectedId] = useState('');
  const [pending, setPending] = useState<GameManagementAction['type'] | null>(null);
  const [startsAt, setStartsAt] = useState(game.startsAt);
  const [venue, setVenue] = useState(game.venue ?? '');
  const [indoor, setIndoor] = useState(Boolean(game.indoor));
  const [courtIds, setCourtIds] = useState<CourtId[]>(game.courtIds?.length ? game.courtIds : [game.court]);
  const [editError, setEditError] = useState('');
  const candidates = game.registrations.filter((member) => member.playerId !== game.hostId);
  const selected = candidates.find((member) => member.playerId === selectedId);
  const courtKey = (game.courtIds?.length ? game.courtIds : [game.court]).join(',');

  useEffect(() => {
    setStartsAt(game.startsAt);
    setVenue(game.venue ?? '');
    setIndoor(Boolean(game.indoor));
    setCourtIds(courtKey ? (courtKey.split(',') as CourtId[]) : []);
    setEditError('');
  }, [game.id, game.startsAt, game.venue, game.indoor, courtKey]);

  function toggleCourt(id: CourtId) {
    setCourtIds((current) => {
      if (current.includes(id)) return current.length === 1 ? current : current.filter((item) => item !== id);
      return current.length >= 3 ? current : [...current, id];
    });
  }

  async function saveDetails() {
    if (pending) return;
    const input = { startsAt, venue, indoor, courtIds };
    const error = validateGameEdit(input, game.sport ?? 'volleyball');
    if (error) {
      setEditError(error);
      return;
    }
    if (!window.confirm('保存新的时间和地点？已报名球友会看到更新。')) return;
    setEditError('');
    setPending('update');
    try {
      await manage({ type: 'update', ...input });
    } finally {
      setPending(null);
    }
  }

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
        <div className="game-management-edit">
          <strong>修改时间与地点</strong>
          <div className="game-management-fields">
            <label className="field">
              开始时间
              <input
                type="datetime-local"
                value={startsAt}
                disabled={Boolean(pending)}
                onChange={(event) => setStartsAt(event.target.value)}
              />
            </label>
            <label className="field">
              地点
              <input
                type="text"
                value={venue}
                maxLength={80}
                placeholder="例如：体育馆二楼 3 号场"
                disabled={Boolean(pending)}
                onChange={(event) => setVenue(event.target.value)}
              />
            </label>
            <label className="field">
              场地环境
              <select
                value={indoor ? 'indoor' : 'outdoor'}
                disabled={Boolean(pending)}
                onChange={(event) => setIndoor(event.target.value === 'indoor')}
              >
                <option value="indoor">室内</option>
                <option value="outdoor">室外</option>
              </select>
            </label>
          </div>
          <div className="game-management-courts">
            <span>具体场地（可多选）</span>
            <div className="courts">
              {COURTS.map((court) => (
                <button
                  key={court.id}
                  type="button"
                  className={`court-toggle ${courtIds.includes(court.id) ? 'on' : ''}`}
                  aria-pressed={courtIds.includes(court.id)}
                  disabled={Boolean(pending)}
                  onClick={() => toggleCourt(court.id)}
                >
                  {court.label}
                </button>
              ))}
            </div>
          </div>
          {editError && (
            <p className="game-management-error" role="alert">
              {editError}
            </p>
          )}
          <button type="button" className="btn primary" disabled={Boolean(pending)} onClick={() => void saveDetails()}>
            {pending === 'update' ? '保存中…' : '保存时间与地点'}
          </button>
        </div>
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
            void apply({ type: 'disband' }, '解散「' + game.title + '」？球局将关闭报名和聊天，并从球局列表移除。')
          }
        >
          {pending === 'disband' ? '正在解散…' : '解散球局'}
        </button>
      </div>
    </details>
  );
}
