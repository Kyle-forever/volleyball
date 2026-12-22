import { useEffect, useRef, useState } from 'react';
import { clamp, MAX_COURTS, MIN_COURTS } from '../domain/draft';
import { distanceToCourt, formatDistance, nearestCourt } from '../domain/geo';
import type { PlanChange } from '../domain/diff';
import type { IntentResult } from '../domain/intent';
import { SPORTS, isRacketSport, minPlayers, sportCourtLabel, type SportId, type RacketFormat } from '../domain/sports';
import { COURTS, POSITIONS, SKILL_LABELS, type CourtId, type Draft, type Plan, type SkillLevel } from '../domain/types';
import type { WeatherAssessment } from '../domain/weather';
import type { CourtControls } from './TacticalCourt';
import { PlanView } from './PlanView';

interface PlannerProps {
  court: CourtControls;
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  intent: IntentResult | null;
  parsing: boolean;
  onParse: (text: string) => void;
  plan: Plan;
  assessment: WeatherAssessment;
  changes: PlanChange[];
  published: boolean;
  publishing: boolean;
  coords: { lat: number; lng: number } | null;
  locating: boolean;
  onLocate: () => Promise<{ lat: number; lng: number } | null>;
  onAcceptChanges: () => void;
  onPublish: () => void;
  /** 传入后运动锁定为子页面选中的项目，隐藏切换入口。 */
  lockedSport?: SportId;
  /** 免登录演示填入示例需求时，同步到输入框。 */
  demoText?: string;
  /** 每次变化时展开全部分组，方便演示时直接看到完整组局方案。 */
  expandSignal?: number;
  /** 是否处于免登录演示草稿。 */
  demo?: boolean;
}

const EXAMPLES: Record<SportId, string[]> = {
  volleyball: ['周五晚上想约 18 个人打球，新手多一点，最好能同时开两场', '明晚 7 点半，约 8 个人打排球'],
  football: ['明晚 8 点，10 人踢球', '周六下午 3 点，6 人足球局'],
  basketball: ['明晚 8 点，10 人打篮球', '周六下午 4 点，6 人打篮球'],
  tableTennis: ['周六下午 3 点，4 人打乒乓球', '今晚 7 点，2 人打乒乓球'],
  tennis: ['周六下午 3 点，4 人打网球双打', '今晚 7 点，2 人打网球单打'],
  badminton: ['周六下午 3 点，4 人打羽毛球双打', '今晚 7 点，2 人打羽毛球单打'],
};

function startTimeLabel(value: string): string {
  const time = value.includes('T') ? value.split('T')[1] : '';
  return time ? time.slice(0, 5) : '时间待定';
}

export function Planner(props: PlannerProps) {
  const {
    draft,
    onChange,
    intent,
    parsing,
    onParse,
    plan,
    assessment,
    changes,
    published,
    publishing,
    coords,
    locating,
    lockedSport,
    demoText,
    expandSignal,
    demo,
  } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    if (!expandSignal) return;
    if (demoText) setText(demoText);
    rootRef.current?.querySelectorAll('details').forEach((node) => {
      node.open = true;
    });
  }, [demoText, expandSignal]);
  const sport = lockedSport ?? draft.sport ?? 'volleyball';
  const minimum = minPlayers(sport, draft.racketFormat);
  const examples = EXAMPLES[sport];
  const primaryCourt = draft.courtIds[0] ?? 'west';
  const nearest = coords ? nearestCourt(coords) : null;
  const hasWarn = plan.warnings.some((warning) => warning.severity === 'warn');
  const skillTotal = (Object.keys(SKILL_LABELS) as SkillLevel[]).reduce(
    (acc, level) => acc + (Number(draft.skillMix[level]) || 0),
    0,
  );
  const positionTotal = POSITIONS.filter((position) => position.id !== 'flexible').reduce(
    (acc, position) => acc + (Number(draft.positionPrefs[position.id]) || 0),
    0,
  );

  const intentSummary = intent
    ? `已解析：${intent.understood.slice(0, 3).join(' · ') || '已识别需求'}`
    : text.trim()
      ? '已输入，待解析'
      : '未输入需求';
  const conditionSummary = `${SPORTS[sport].label} · ${draft.targetPlayers}人 · ${draft.maxCourts}块场地 · ${startTimeLabel(draft.startsAt)}`;
  const prefsSummary =
    sport === 'volleyball'
      ? skillTotal > 0 || positionTotal > 0
        ? `水平 ${skillTotal} 人 · 位置 ${positionTotal} 人`
        : '未设置（可选）'
      : skillTotal > 0
        ? `水平 ${skillTotal} 人`
        : '未设置（可选）';
  const planSummary = `${plan.format.teams}队×${plan.format.teamSize}人 · ${hasWarn ? '有提示' : '校验通过'} · ${published ? '已发布' : '待发布'}`;

  function toggleCourt(id: CourtId) {
    const has = draft.courtIds.includes(id);
    if (has && draft.courtIds.length === 1) return;
    const next = has ? draft.courtIds.filter((court) => court !== id) : [...draft.courtIds, id];
    onChange({ courtIds: next.slice(0, 3) });
  }

  function pickVenue(id: CourtId) {
    const others = draft.courtIds.filter((court) => court !== id);
    const courtIds = [id, ...others].slice(0, 3);
    onChange({ courtIds, maxCourts: Math.max(1, draft.maxCourts) });
  }

  async function pickNearestVenue() {
    const position = await props.onLocate();
    if (position) {
      const court = nearestCourt(position);
      const primaryLabel = sportCourtLabel(sport, court);
      const sportSite = sport === 'volleyball' ? undefined : primaryLabel;
      onChange({
        courtIds: [court, ...draft.courtIds.filter((id) => id !== court)].slice(0, 3),
        ...(sportSite ? { venue: draft.venue?.trim() ? draft.venue : sportSite } : {}),
      });
    }
  }

  return (
    <div className="planner" ref={rootRef}>
      <details className="planner-group planner-group--intent">
        <summary className="planner-group__head">
          <span className="planner-group__bar">
            <span className="planner-group__num">01</span>
            <span className="planner-group__title">需求输入</span>
            <span className="planner-group__chevron" aria-hidden="true" />
          </span>
          <span className="planner-group__meta">
            <span className="planner-group__intro">
              用一句话描述时间、人数和想怎么打，AI 会帮你整理成组局条件。
            </span>
            <span className="planner-group__status" title={intentSummary}>
              {intentSummary}
            </span>
          </span>
        </summary>
        <div className="planner-group__body">
          <div className="intent">
            <textarea
              value={text}
              aria-label="用一句话描述你的约球需求"
              placeholder={`例如：${examples[1]}`}
              onChange={(event) => setText(event.target.value)}
            />
            <button type="button" className="btn primary" disabled={parsing || !text.trim()} onClick={() => onParse(text)}>
              {parsing ? '解析中…' : 'AI 解析需求'}
            </button>
          </div>

          <div className="examples">
            {examples.map((example) => (
              <button type="button" className="example" key={example} onClick={() => setText(example)}>
                {example.slice(0, 16)}…
              </button>
            ))}
          </div>

          {intent && (
            <div className="understood" aria-live="polite">
              <div className="understood-head">
                <span className="ai-mark">AI</span>
                <div>
                  <b>我理解到的需求</b>
                  <small>
                    {demo
                      ? '免登录演示：本地解析 + 规则校验，结果可直接修改'
                      : intent.source === 'llm'
                        ? '大模型解析，规则校验后可直接修改'
                        : '本地解析（未配置模型时的兜底），结果可直接修改'}
                  </small>
                </div>
              </div>
              <div className="fact-list">
                {intent.understood.map((fact) => (
                  <span className="fact" key={fact}>
                    {fact}
                  </span>
                ))}
                {intent.understood.length === 0 && <span className="fact">没有识别出明确需求，请手动填写</span>}
              </div>
              {intent.uncertainty.length > 0 && <p className="uncertain">需要你确认：{intent.uncertainty.join('；')}</p>}
            </div>
          )}
        </div>
      </details>

      <details className="planner-group planner-group--conditions">
        <summary className="planner-group__head">
          <span className="planner-group__bar">
            <span className="planner-group__num">02</span>
            <span className="planner-group__title">组局条件</span>
            <span className="planner-group__chevron" aria-hidden="true" />
          </span>
          <span className="planner-group__meta">
            <span className="planner-group__intro">
              确认时间、人数、场地和到场位置，方案会按这些条件生成。
            </span>
            <span className="planner-group__status" title={conditionSummary}>
              {conditionSummary}
            </span>
          </span>
        </summary>
        <div className="planner-group__body">
          <h4 className="planner-subhead">基础信息</h4>
          <div className="controls">
            {!lockedSport && (
              <label className="field sport-picker">
                运动项目
                <select
                  value={sport}
                  disabled={parsing || publishing}
                  onChange={(event) => onChange({ sport: event.target.value as SportId })}
                >
                  {Object.entries(SPORTS).map(([id, item]) => (
                    <option key={id} value={id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {isRacketSport(sport) && (
              <label className="field">
                打法
                <select
                  value={draft.racketFormat ?? 'singles'}
                  onChange={(event) => {
                    const racketFormat = event.target.value as RacketFormat;
                    const size = racketFormat === 'doubles' ? 2 : 1;
                    onChange({
                      racketFormat,
                      targetPlayers: Math.max(size * 2, Math.ceil(draft.targetPlayers / size) * size),
                    });
                  }}
                >
                  <option value="singles">单打</option>
                  <option value="doubles">双打</option>
                </select>
              </label>
            )}
            <label className="field">
              球局名称
              <input value={draft.title} maxLength={40} onChange={(event) => onChange({ title: event.target.value })} />
            </label>
            <label className="field">
              开始时间
              <input
                type="datetime-local"
                value={draft.startsAt}
                onChange={(event) => onChange({ startsAt: event.target.value })}
              />
            </label>
            <label className="field">
              时长
              <select value={draft.durationMin} onChange={(event) => onChange({ durationMin: Number(event.target.value) })}>
                <option value={60}>1 小时</option>
                <option value={90}>1.5 小时</option>
                <option value={120}>2 小时</option>
                <option value={150}>2.5 小时</option>
                <option value={180}>3 小时</option>
              </select>
            </label>
            <label className="field">
              预计到场人数
              <input
                type="number"
                min={minimum}
                step={draft.racketFormat === 'doubles' ? 2 : 1}
                max={36}
                value={draft.targetPlayers}
                onChange={(event) => onChange({ targetPlayers: Number(event.target.value) })}
              />
            </label>
            <label className="field">
              场地数量（最多同时开）
              <input
                type="number"
                min={MIN_COURTS}
                max={MAX_COURTS}
                value={draft.maxCourts}
                onChange={(event) => onChange({ maxCourts: clamp(Number(event.target.value), MIN_COURTS, MAX_COURTS) })}
              />
            </label>
            {sport !== 'volleyball' && (
              <>
                <label className="field">
                  球局地点
                  <input
                    value={draft.venue ?? ''}
                    maxLength={80}
                    placeholder="填写球馆或球场名称"
                    onChange={(event) => onChange({ venue: event.target.value })}
                  />
                </label>
                <label className="field">
                  场地环境
                  <select
                    value={draft.indoor ? 'indoor' : 'outdoor'}
                    onChange={(event) => onChange({ indoor: event.target.value === 'indoor' })}
                  >
                    <option value="outdoor">室外</option>
                    <option value="indoor">室内</option>
                  </select>
                </label>
              </>
            )}
          </div>

          <h4 className="planner-subhead">场地与到场</h4>
          <div className="venue-field">
            <span className="venue-heading">具体场地（可多选）</span>
            <div className="courts">
              {COURTS.map((court) => (
                <button
                  type="button"
                  key={court.id}
                  className={`court-toggle ${draft.courtIds.includes(court.id) ? 'on' : ''}`}
                  aria-pressed={draft.courtIds.includes(court.id)}
                  onClick={() => toggleCourt(court.id)}
                >
                  {sportCourtLabel(sport, court.id)}
                </button>
              ))}
            </div>
            {draft.maxCourts > draft.courtIds.length && (
              <small className="venue-hint">超过已选具体球场的部分按“第 N 场地”排轮换</small>
            )}
          </div>

          <div className="venue-field">
            <span className="venue-heading">主发布球场（球友到场地点）</span>
            <div className="courts" role="group" aria-label="主发布球场">
              {COURTS.map((court) => (
                <button
                  type="button"
                  key={court.id}
                  className={`court-toggle ${primaryCourt === court.id ? 'on' : ''}`}
                  aria-pressed={primaryCourt === court.id}
                  onClick={() => pickVenue(court.id)}
                >
                  {sportCourtLabel(sport, court.id)}
                </button>
              ))}
            </div>
          </div>

          <div className="venue-locate">
            <button type="button" className="btn" disabled={locating} onClick={() => void pickNearestVenue()}>
              {locating ? '定位中…' : '⌖ 位置选最近球场'}
            </button>
            {coords && nearest && (
              <span className="venue-hint">
                最近：{sportCourtLabel(sport, nearest)}（{formatDistance(distanceToCourt(nearest, coords))}）
              </span>
            )}
          </div>
        </div>
      </details>

      <details className="planner-group planner-group--prefs">
        <summary className="planner-group__head">
          <span className="planner-group__bar">
            <span className="planner-group__num">03</span>
            <span className="planner-group__title">分配偏好（可选）</span>
            <span className="planner-group__chevron" aria-hidden="true" />
          </span>
          <span className="planner-group__meta">
            <span className="planner-group__intro">按水平或位置偏好微调分队，不填也可以。</span>
            <span className="planner-group__status" title={prefsSummary}>
              {prefsSummary}
            </span>
          </span>
        </summary>
        <div className="planner-group__body">
          <h4 className="planner-subhead">水平结构</h4>
          <div className="field-row">
            {(Object.keys(SKILL_LABELS) as SkillLevel[]).map((level) => (
              <label className="field" key={level}>
                {SKILL_LABELS[level]}人数
                <input
                  type="number"
                  min={0}
                  max={36}
                  value={draft.skillMix[level]}
                  onChange={(event) =>
                    onChange({
                      skillMix: {
                        ...draft.skillMix,
                        [level]: Number(event.target.value),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
          {sport === 'volleyball' && (
            <>
              <h4 className="planner-subhead">位置偏好</h4>
              <div className="prefs">
                {POSITIONS.map((position) => (
                  <div className="pref" key={position.id}>
                    <label htmlFor={`pref-${position.id}`}>{position.label}</label>
                    <input
                      id={`pref-${position.id}`}
                      type="number"
                      min={0}
                      max={36}
                      value={draft.positionPrefs[position.id]}
                      onChange={(event) =>
                        onChange({
                          positionPrefs: {
                            ...draft.positionPrefs,
                            [position.id]: Number(event.target.value),
                          },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </details>

      <details className="planner-group planner-group--plan">
        <summary className="planner-group__head">
          <span className="planner-group__bar">
            <span className="planner-group__num">04</span>
            <span className="planner-group__title">方案与发布</span>
            <span className="planner-group__chevron" aria-hidden="true" />
          </span>
          <span className="planner-group__meta">
            <span className="planner-group__intro">查看分队、轮换和调整说明，确认后发布球局。</span>
            <span className="planner-group__status" title={planSummary}>
              {planSummary}
            </span>
          </span>
        </summary>
        <div className="planner-group__body">
          <PlanView
            court={props.court}
            plan={plan}
            draft={draft}
            assessment={assessment}
            changes={changes}
            published={published}
            publishing={publishing}
            onAcceptChanges={props.onAcceptChanges}
            onPublish={props.onPublish}
          />
        </div>
      </details>
    </div>
  );
}
