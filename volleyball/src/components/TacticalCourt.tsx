import { useState, type CSSProperties } from 'react';
import { courtSlotLabel, POSITION_LABELS, POSITIONS, type Draft, type Plan, type PlayerInput } from '../domain/types';
import { buildPlan, rotationTimeLabel } from '../domain/plan';
import {
  applyTeams,
  balance,
  changePlayerPosition,
  courtOrder,
  gaps,
  shuffle,
  spots,
  suggestedRoles,
  swap,
} from '../domain/court';
import { canAdjustPlayer, canSwapPlayer } from '../domain/lineup';
import './TacticalCourt.css';

export interface CourtControls {
  key: string;
  onEdit: (rows: PlayerInput[][] | null) => void;
}

export function TacticalCourt({
  plan: source,
  draft,
  onEdit,
  currentUserId,
  canEditAll = true,
}: {
  plan: Plan;
  draft: Draft;
  onEdit: CourtControls['onEdit'];
  currentUserId?: string;
  canEditAll?: boolean;
}) {
  const [preview, setPreview] = useState<{ name: string; plan: Plan } | null>(null);
  const plan = preview?.plan ?? source;
  const [roundIndex, setRound] = useState(0);
  const [court, setCourt] = useState(0);
  const [steps, setSteps] = useState<Record<string, number>>({});
  const [orders, setOrders] = useState<Record<string, number[]>>({});
  const [selected, select] = useState('');
  const [message, say] = useState('');
  const round = plan.rotation[roundIndex] ?? plan.rotation[0];
  const match = round?.matches[court] ?? round?.matches[0];
  if (!match) return <p>暂无可用对局</p>;
  const teams = plan.teams;
  const pair = [match.home, match.away].map((id) => teams.find((t) => t.id === id)!);
  const players = teams.flatMap((t) => t.players);
  const capacity = Math.max(6, ...pair.map((t) => 2 * Math.ceil(t.players.length / 2)));
  const lineups = pair.map((team) => ({
    team,
    slots: Array.from({ length: capacity }, (_, i) => team.players[i]?.id ?? 'vacant:' + team.id + ':' + i),
    order: orders[team.id] ?? courtOrder(team.players, capacity),
  }));
  const emptySelected = selected.startsWith('vacant:');
  function rotate(ids: string[]) {
    const next = { ...steps };
    ids.forEach((id) => {
      next[id] = (next[id] ?? 0) + 1;
    });
    setSteps(next);
    select('');
    say((ids.length === 2 ? '双方' : ids[0] + ' 队') + '顺时针轮转一位，空缺随队移动');
  }
  function resetSpots() {
    setSteps({});
    setOrders({});
    select('');
    say('已恢复本局初始站位，保留当前分队');
  }
  const picked = players.find((p) => p.id === selected);
  const estimated = players.filter((p) => p.source === 'estimated').length;
  const gap = Math.abs(pair[0].averageSkill - pair[1].averageSkill);
  function canExchange(a: string, b: string): boolean {
    if (canEditAll) return true;
    if (!currentUserId) return false;
    const aIsSelf = a === currentUserId;
    const bIsSelf = b === currentUserId;
    if (!aIsSelf && !bIsSelf) return false;
    const aVacant = a.startsWith('vacant:');
    const bVacant = b.startsWith('vacant:');
    if (aVacant || bVacant) {
      return lineups.some((lineup) => lineup.slots.includes(a) && lineup.slots.includes(b));
    }
    if (aIsSelf === bIsSelf) return false;
    return canSwapPlayer(teams, currentUserId, aIsSelf ? b : a, false);
  }
  function handlePick(id: string) {
    if (selected && id === selected) {
      select('');
      return;
    }
    if (selected) {
      if (!canExchange(selected, id)) {
        say('只能在本队内调整自己的位置，不能改动其他人的位置。');
        select('');
        return;
      }
      exchange(selected, id);
      return;
    }
    if (id.startsWith('vacant:')) {
      if (canEditAll) {
        select(id);
      } else {
        say('请先点击自己的站位，再点击同队空位换位。');
      }
      return;
    }
    const player = players.find((p) => p.id === id);
    if (player && canAdjustPlayer(player.id, currentUserId, canEditAll)) {
      select(id);
    } else {
      say('只能调整自己的站位，不能修改其他球员。');
    }
  }
  function navigate(index: number, slot: number) {
    setRound(index);
    setCourt(slot);
    setSteps({});
    setOrders({});
    select('');
    say('');
  }
  function update(rows: PlayerInput[][], note: string) {
    if (preview) setPreview({ ...preview, plan: applyTeams(plan, rows) });
    else onEdit(rows);
    say(note);
    select('');
  }
  function exchange(a: string, b: string) {
    if (a === b) {
      select('');
      return;
    }
    if (!canExchange(a, b)) {
      say('只能调整自己的站位，不能改动其他人的位置。');
      select('');
      return;
    }
    if (a.startsWith('vacant:') || b.startsWith('vacant:')) {
      const side = lineups.find((l) => l.slots.includes(a) && l.slots.includes(b));
      select('');
      if (!side) {
        say('请将空缺与同队队员换位');
        return;
      }
      const i = side.slots.indexOf(a),
        j = side.slots.indexOf(b);
      const order = side.order.slice();
      [order[i], order[j]] = [order[j], order[i]];
      setOrders({ ...orders, [side.team.id]: order });
      say('已调整 ' + side.team.label + ' 的空缺站位');
      return;
    }
    const first = players.find((p) => p.id === a),
      second = players.find((p) => p.id === b);
    if (first && second) update(swap(teams, a, b), first.name + ' 与 ' + second.name + ' 已换位');
  }
  function simulate(player: PlayerInput) {
    const remaining = players.filter((p) => p.id !== player.id);
    setPreview({
      name: player.name,
      plan: buildPlan({ draft: { ...draft, targetPlayers: remaining.length }, players: remaining }),
    });
    navigate(0, 0);
  }
  return (
    <section className="tc" aria-label="排球动态分队">
      <div className="tc-nav">
        <div>
          <strong>
            {round.label} / {plan.rotation.length} 局
          </strong>
          {rotationTimeLabel(round)}
        </div>
        {plan.rotation.length > 1 && (
          <div>
            <button type="button" disabled={!roundIndex} onClick={() => navigate(roundIndex - 1, 0)}>
              上一局
            </button>
            <button type="button" onClick={() => navigate((roundIndex + 1) % plan.rotation.length, 0)}>
              {roundIndex === plan.rotation.length - 1 ? '回到首局' : '下一局 →'}
            </button>
          </div>
        )}
      </div>
      <div className="tc-tabs">
        {round.matches.map((m, i) => (
          <button type="button" key={m.courtId} aria-pressed={match === m} onClick={() => navigate(roundIndex, i)}>
            {courtSlotLabel(m.courtId)} · {m.home} vs {m.away}
          </button>
        ))}
        {round.resting.length > 0 && <span>轮休 {round.resting.join('、')} 队</span>}
      </div>
      {preview && (
        <div className="tc-note">
          模拟 {preview.name} 离场 · 已按 {players.length} 人重排，原方案保留
          <button
            type="button"
            onClick={() => {
              setPreview(null);
              navigate(0, 0);
            }}
          >
            结束模拟
          </button>
        </div>
      )}
      <div className="tc-arena">
        <div className="tc-score">
          {pair.map((t) => (
            <div key={t.id}>
              <b>{t.label}</b>
              <span>
                {t.players.length} 人 · 均值 {t.players.length ? t.averageSkill.toFixed(1) : '—'}
              </span>
            </div>
          ))}
          <div>
            <b>{pair.every((t) => t.players.length) ? gap.toFixed(1) : '—'}</b>
            <span>平均水平差</span>
          </div>
        </div>
        <div className="tc-floor" key={round.index + '-' + match.courtId}>
          {lineups.map(({ team, slots: ids, order }) => {
            const count = capacity,
              cols = Math.max(3, Math.ceil(count / 2));
            const slots = spots(count, steps[team.id] ?? 0);
            const roles = suggestedRoles(team.players);
            return (
              <div className="tc-half" key={team.id} style={{ '--cols': cols } as CSSProperties}>
                {ids.map((id, i) => {
                  const p = team.players[i];
                  const editable = canEditAll || Boolean(p && canAdjustPlayer(p.id, currentUserId, canEditAll));
                  const slot = slots[order[i]];
                  const zone = capacity === 6 ? [4, 3, 2, 5, 6, 1][slot] : slot + 1;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={(p ? 'tc-player' : 'tc-player tc-vacant') + (p?.id === currentUserId ? ' tc-me' : '')}
                      data-player={id}
                      data-zone={zone}
                      data-editable={editable}
                      style={{ '--x': Math.floor(slot / cols), '--y': slot % cols } as CSSProperties}
                      title={
                        !p
                          ? team.label + ' · ' + zone + '号位空缺'
                          : p.name +
                            ' · ' +
                            p.positions.map((pos) => POSITION_LABELS[pos]).join(' / ') +
                            ' · 水平 ' +
                            p.skill
                      }
                      aria-pressed={selected === id}
                      draggable={editable}
                      onDragStart={(e) => {
                        if (!editable) return;
                        e.dataTransfer.setData('text/plain', id);
                        e.dataTransfer.effectAllowed = 'move';
                        select(id);
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const source = e.dataTransfer.getData('text/plain');
                        if (source) exchange(source, id);
                      }}
                      onClick={() => handlePick(id)}
                    >
                      <strong>
                        {p?.id === currentUserId && <em className="tc-me-tag">我</em>}
                        {p?.name ?? '空缺'}
                      </strong>
                      {!p ? (
                        <small>{zone} 号位</small>
                      ) : (
                        <>
                          <small>
                            {p.positions[0] === 'flexible' && roles[i] !== 'flexible' ? '拟' : ''}
                            {POSITION_LABELS[roles[i]]} · {p.skill}
                            {p.source === 'estimated' ? ' 估' : ''}
                          </small>
                          <span className="tc-zone">{zone}</span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        <div className="tc-status">
          {pair.map((t) => {
            const missing = gaps(t.players);
            return (
              <span key={t.id} className={missing.length ? 'tc-warn' : ''}>
                {t.id} 队 · {missing.length ? '待补 ' + missing.join('、') : '二传与防守齐备'}
              </span>
            );
          })}
        </div>
      </div>
      <div className="tc-turn">
        {pair.map((t) => (
          <button type="button" key={t.id} onClick={() => rotate([t.id])}>
            ↻ {t.id} 队轮转 · {(steps[t.id] ?? 0) % capacity}/{capacity}
          </button>
        ))}
        <button type="button" onClick={resetSpots}>
          复原站位
        </button>
      </div>
      <div className="tc-actions">
        {canEditAll && (
          <>
            <button
              type="button"
              onClick={() => {
                const rows = balance(teams);
                const changed = rows.some((r, i) => r.some((p, j) => p !== teams[i].players[j]));
                update(rows, changed ? '已按全队平均水平与关键位置覆盖调整' : '当前未找到更优的两人交换');
              }}
            >
              智能平衡
            </button>
          </>
        )}
        <button type="button" onClick={() => rotate(pair.map((t) => t.id))}>
          双方轮转
        </button>
        {canEditAll && (
          <>
            <button type="button" onClick={() => update(shuffle(teams), '已打乱所有队伍，人数不变')}>
              重新分队
            </button>
            <button
              type="button"
              onClick={() => {
                onEdit(null);
                setPreview(null);
                navigate(0, 0);
              }}
            >
              重置
            </button>
          </>
        )}
      </div>
      <div className="tc-feedback" role="status">
        {emptySelected ? (
          <>
            <span>已选空缺 · 点击同队球员换位</span>
            <button type="button" onClick={() => select('')}>
              取消
            </button>
          </>
        ) : picked ? (
          <>
            <span>已选 {picked.name} · 再点一人换位</span>
            <label>
              位置{' '}
              <select
                value={picked.positions[0] ?? 'flexible'}
                onChange={(e) => {
                  const position = e.target.value as PlayerInput['positions'][number];
                  update(
                    changePlayerPosition(teams, picked.id, position),
                    picked.name + ' 的位置已设为 ' + POSITION_LABELS[position],
                  );
                }}
              >
                {POSITIONS.map((position) => (
                  <option key={position.id} value={position.id}>
                    {position.label}
                  </option>
                ))}
              </select>
            </label>
            {canEditAll && (
              <label>
                水平{' '}
                <select
                  value={picked.skill}
                  onChange={(e) => {
                    const skill = Number(e.target.value) as PlayerInput['skill'];
                    update(
                      teams.map((t) => t.players.map((p) => (p.id === picked.id ? { ...p, skill } : p))),
                      picked.name + ' 的水平已设为 ' + skill + ' 分',
                    );
                  }}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} 分
                    </option>
                  ))}
                </select>
              </label>
            )}
            {canEditAll && !preview && players.length > 1 && (
              <button type="button" onClick={() => simulate(picked)}>
                模拟离场
              </button>
            )}
            <button type="button" onClick={() => select('')}>
              取消
            </button>
          </>
        ) : (
          message ||
          (canEditAll
            ? '点选或拖动换位，空缺可与同队球员互换。点选球员可调整位置和水平。'
            : '点击自己的站位后，再点击同队球员或空位换位；也可以调整自己的位置偏好，确认同步后所有球友可见。')
        )}
      </div>
      <div className="tc-meta">
        角标为站位编号，空缺参与轮转，不计入人数和均值。
        {estimated > 0 ? '“估”为预估球员（' + estimated + ' 人），' : ''}
        “拟”为建议位置，待补指尚无人明确偏好。未填水平默认 3 分，满分 5 分。
        {canEditAll
          ? '站位调整可先预览，由队长确认同步后生效；轮转为站位演示，所有已报名球友都可操作。'
          : '你可以调整自己的站位与位置偏好，确认同步后所有球友可见；站位轮转（含双方轮转）所有已报名球友都可操作，仅作站位演示；其他球员和分队由房主调整。'}
      </div>
    </section>
  );
}
