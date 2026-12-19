import type { PlanChange } from '../domain/diff';
import { TacticalCourt, type CourtControls } from './TacticalCourt';
import { rotationTimeLabel } from '../domain/plan';
import { SPORTS, sportCourtLabel } from '../domain/sports';
import { POSITION_LABELS, type Draft, type Plan } from '../domain/types';
import { type WeatherAssessment, verdictLabel } from '../domain/weather';

interface PlanViewProps {
  court: CourtControls;
  plan: Plan;
  draft: Draft;
  assessment: WeatherAssessment;
  changes: PlanChange[];
  published: boolean;
  publishing: boolean;
  onAcceptChanges: () => void;
  onPublish: () => void;
}

function toneOf(verdict: WeatherAssessment['verdict']): string {
  if (verdict === 'good') return 'tone-good';
  if (verdict === 'caution') return 'tone-warn';
  return 'tone-bad';
}

function roundMinutes(plan: Plan): number | null {
  const first = plan.rotation[0];
  if (!first) return null;
  const minutes = Math.round((Date.parse(first.endISO) - Date.parse(first.startISO)) / 60000);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

export function PlanView({
  court,
  plan,
  draft,
  assessment,
  changes,
  published,
  publishing,
  onAcceptChanges,
  onPublish,
}: PlanViewProps) {
  const sport = draft.sport ?? 'volleyball';
  const primaryCourt = draft.courtIds[0] ?? 'west';
  const players = plan.teams.reduce((acc, team) => acc + team.players.length, 0);
  const filledPrefs = Math.min(
    players,
    Object.entries(draft.positionPrefs)
      .filter(([key]) => key !== 'flexible')
      .reduce((acc, [, value]) => acc + value, 0),
  );
  const hasWarn = plan.warnings.some((warning) => warning.severity === 'warn');
  const perRound = roundMinutes(plan);
  const warningSummary = plan.warnings.length > 0 ? `${plan.warnings.length} 条提示` : '无警告';

  return (
    <div className="plan">
      <div className="plan-summary">
        <div className="plan-summary-head">
          <b className="plan-summary-title">方案摘要</b>
          <span className="plan-summary-meta">
            {SPORTS[sport].label} · {plan.format.teams}队 × {plan.format.teamSize}人 · 轮换 {plan.rotation.length} 局
          </span>
          <span className="plan-badge">{hasWarn ? '规则校验 · 有提示' : '校验通过'}</span>
        </div>
        <div className="factors">
          <span className="factor">
            到场规模 <strong>{players} 人</strong>
          </span>
          <span className="factor">
            场地 <strong>{plan.format.courts} 块</strong>
          </span>
          {!draft.indoor && (
            <span className={`factor ${toneOf(assessment.verdict)}`}>
              风况 <strong>{verdictLabel(assessment.verdict)}</strong>
            </span>
          )}
          {sport === 'volleyball' && (
            <span className="factor">
              位置偏好{' '}
              <strong>
                {filledPrefs}/{players} 人
              </strong>
            </span>
          )}
        </div>
      </div>

      {changes.length > 0 && (
        <div className="banner">
          <div>
            <h3>方案有 {changes.length} 处调整</h3>
            <ul>
              {changes.slice(0, 4).map((change) => (
                <li key={change.id}>{change.message}</li>
              ))}
            </ul>
          </div>
          <button type="button" className="btn" onClick={onAcceptChanges}>
            接受调整
          </button>
        </div>
      )}

      <details className="plan-fold" open>
        <summary className="plan-fold__head">
          <span className="plan-fold__title">{sport === 'volleyball' ? '可视化球场' : '分队'}</span>
          <span className="plan-fold__meta">
            {plan.teams.length} 队 · {players} 人
          </span>
          <span className="plan-fold__chevron" aria-hidden="true" />
        </summary>
        <div className="plan-fold__body">
          {sport === 'volleyball' ? (
            <TacticalCourt key={court.key} plan={plan} draft={draft} onEdit={court.onEdit} />
          ) : (
            <div className="teams">
              {plan.teams.map((team) => (
                <article className="team" key={team.id}>
                  <div className="team-head">
                    <b>{team.label}</b>
                    <span>
                      {team.players.length} 人 · 平均 {team.averageSkill}
                    </span>
                  </div>

                  <div className="team-players">
                    {team.players.map((player) => {
                      const primary = player.positions[0] ?? 'flexible';
                      return (
                        <span className={`player ${primary !== 'flexible' ? 'primary' : ''}`} key={player.id}>
                          {primary === 'flexible' ? '' : `${POSITION_LABELS[primary].slice(0, 1)} `}
                          {player.name}
                          {player.source === 'estimated' ? '' : ' ✓'}
                        </span>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </details>

      <details className="plan-fold">
        <summary className="plan-fold__head">
          <span className="plan-fold__title">轮换安排</span>
          <span className="plan-fold__meta">
            {plan.rotation.length} 局{perRound ? ` · 每局 ${perRound} 分钟` : ''}
          </span>
          <span className="plan-fold__chevron" aria-hidden="true" />
        </summary>
        <div className="plan-fold__body">
          <div className="rotation">
            <table>
              <caption className="plan-sub" style={{ textAlign: 'left', marginBottom: 8 }}>
                每局结束后按表轮转，休息次数尽量均衡
              </caption>
              <thead>
                <tr>
                  <th scope="col">局次</th>
                  <th scope="col">时间</th>
                  <th scope="col">对局</th>
                  <th scope="col">轮换休息</th>
                </tr>
              </thead>
              <tbody>
                {plan.rotation.map((round) => (
                  <tr key={round.index}>
                    <td>{round.label}</td>
                    <td>{rotationTimeLabel(round)}</td>
                    <td>
                      {round.matches.map((match) => (
                        <span className="match" key={`${match.home}-${match.away}`}>
                          <em>{sportCourtLabel(sport, match.courtId)}</em> {match.home} vs {match.away}
                        </span>
                      ))}
                    </td>
                    <td className="rest">{round.resting.length > 0 ? round.resting.join('、') : '无'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>

      <details className="plan-fold">
        <summary className="plan-fold__head">
          <span className="plan-fold__title">说明与提示</span>
          <span className="plan-fold__meta">
            {plan.reasons.length} 条理由 · {warningSummary}
          </span>
          <span className="plan-fold__chevron" aria-hidden="true" />
        </summary>
        <div className="plan-fold__body">
          {plan.reasons.length > 0 && (
            <ul className="reasons">
              {plan.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
          {plan.warnings.length > 0 && (
            <ul className="warnings">
              {plan.warnings.map((warning) => (
                <li key={warning.code} className={warning.severity}>
                  {warning.message}
                </li>
              ))}
            </ul>
          )}
          {plan.alternatives.length > 0 && (
            <div className="alternatives">
              {plan.alternatives.map((alternative) => (
                <div className="alt" key={alternative.id}>
                  <b>
                    备选：{alternative.teams} 队 × {alternative.teamSize} 人
                  </b>
                  {alternative.note}
                </div>
              ))}
            </div>
          )}
          {plan.reasons.length === 0 && plan.warnings.length === 0 && plan.alternatives.length === 0 && (
            <p className="plan-sub">暂无额外说明。</p>
          )}
        </div>
      </details>

      <div className="plan-publish">
        <span className="plan-publish__venue">
          发布到：<strong>{sportCourtLabel(sport, primaryCourt)}</strong>
        </span>
        <button type="button" className="btn primary" disabled={publishing} onClick={onPublish}>
          {publishing ? '发布中…' : published ? '球局已发布 · 再发一场' : '确认并发布球局'}
        </button>
      </div>
    </div>
  );
}
