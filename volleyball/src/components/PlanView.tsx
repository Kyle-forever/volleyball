import type { PlanChange } from '../domain/diff';
import { distanceToCourt, formatDistance, nearestCourt, type Coords } from '../domain/geo';
import { describeTeamRoles, rotationTimeLabel } from '../domain/plan';
import { SPORTS, isRacketSport, sportCourtLabel } from '../domain/sports';
import { COURTS, POSITION_LABELS, type CourtId, type Draft, type Plan } from '../domain/types';
import { type WeatherAssessment, verdictLabel } from '../domain/weather';

interface PlanViewProps {
  plan: Plan;
  draft: Draft;
  assessment: WeatherAssessment;
  changes: PlanChange[];
  published: boolean;
  publishing: boolean;
  onAcceptChanges: () => void;
  onPublish: () => void;
  onVenueChange: (court: CourtId) => void;
  coords: Coords | null;
  locating: boolean;
  onPickNearestVenue: () => void;
}

function toneOf(verdict: WeatherAssessment['verdict']): string {
  if (verdict === 'good') return 'tone-good';
  if (verdict === 'caution') return 'tone-warn';
  return 'tone-bad';
}

export function PlanView({
  plan,
  draft,
  assessment,
  changes,
  published,
  publishing,
  onAcceptChanges,
  onPublish,
  onVenueChange,
  coords,
  locating,
  onPickNearestVenue,
}: PlanViewProps) {
  const sport = draft.sport ?? 'volleyball';
  const primaryCourt = draft.courtIds[0] ?? 'west';
  const nearest = coords ? nearestCourt(coords) : null;
  const players = plan.teams.reduce((acc, team) => acc + team.players.length, 0);
  const filledPrefs = Math.min(
    players,
    Object.entries(draft.positionPrefs)
      .filter(([key]) => key !== 'flexible')
      .reduce((acc, [, value]) => acc + value, 0),
  );
  const hasWarn = plan.warnings.some((warning) => warning.severity === 'warn');

  return (
    <div className="plan">
      <div className="plan-head">
        <div>
          <h3 className="plan-title">
            AI 组局方案 · {SPORTS[sport].label}
            {isRacketSport(sport) ? (draft.racketFormat === 'doubles' ? '双打' : '单打') : ''}
            方案 · {plan.format.teams} 队 × {plan.format.teamSize} 人
          </h3>
          <p className="plan-sub">
            {plan.format.courts} 块场地 · 轮换 {plan.rotation.length} 局 · 建议可逐项修改，确认后才发布
          </p>
        </div>
        <span className="plan-badge">{hasWarn ? '规则校验 · 有提示' : '规则校验通过'}</span>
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

      <ul className="reasons">
        {plan.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>

      <div className="teams">
        {plan.teams.map((team) => (
          <article className="team" key={team.id}>
            <div className="team-head">
              <b>{team.label}</b>
              <span>
                {team.players.length} 人 · 平均 {team.averageSkill}
              </span>
            </div>
            {sport === 'volleyball' && <div className="team-roles">{describeTeamRoles(team)}</div>}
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

      <div className="rotation">
        <table>
          <caption className="plan-sub" style={{ textAlign: 'left', marginBottom: 8 }}>
            轮换安排（每局结束后按表轮转，休息次数尽量均衡）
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

      <div className="plan-actions">
        <div className="venue-pick">
          <span className="venue-label">发布球场（球友到场地点）</span>
          <div className="courts" role="group" aria-label="发布球场">
            {COURTS.map((court) => (
              <button
                type="button"
                key={court.id}
                className={`court-toggle ${primaryCourt === court.id ? 'on' : ''}`}
                aria-pressed={primaryCourt === court.id}
                onClick={() => onVenueChange(court.id)}
              >
                {sportCourtLabel(sport, court.id)}
              </button>
            ))}
          </div>
          <button type="button" className="btn" disabled={locating} onClick={onPickNearestVenue}>
            {locating ? '定位中…' : '⌖ 位置选最近球场'}
          </button>
          {coords && nearest && (
            <span className="venue-hint">
              最近：{sportCourtLabel(sport, nearest)}（{formatDistance(distanceToCourt(nearest, coords))}）
            </span>
          )}
        </div>
        <button type="button" className="btn primary" disabled={publishing} onClick={onPublish}>
          {publishing ? '发布中…' : published ? '球局已发布 · 再发一场' : '确认并发布球局'}
        </button>
      </div>
    </div>
  );
}
