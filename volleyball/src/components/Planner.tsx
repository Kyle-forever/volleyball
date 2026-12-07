import { useState } from 'react';
import type { PlanChange } from '../domain/diff';
import type { IntentResult } from '../domain/intent';
import { COURTS, POSITIONS, SKILL_LABELS, type CourtId, type Draft, type Plan, type SkillLevel } from '../domain/types';
import type { WeatherAssessment } from '../domain/weather';
import { PlanView } from './PlanView';

interface PlannerProps {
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
  onAcceptChanges: () => void;
  onPublish: () => void;
}

const EXAMPLES = [
  '周五晚上想约 18 个人打球，新手多一点，最好能同时开两场',
  '明天 8 点，10 个人，随便打打',
  '周六下午 3 点，24 人，想开三块场地',
];

export function Planner(props: PlannerProps) {
  const { draft, onChange, intent, parsing, onParse, plan, assessment, changes, published, publishing } = props;
  const [text, setText] = useState(EXAMPLES[0] ?? '');

  function toggleCourt(id: CourtId) {
    const has = draft.courtIds.includes(id);
    if (has && draft.courtIds.length === 1) return;
    const next = has ? draft.courtIds.filter((court) => court !== id) : [...draft.courtIds, id];
    onChange({ courtIds: next.slice(0, 3) });
  }

  return (
    <div className="planner">
      <div className="intent">
        <textarea
          value={text}
          aria-label="用一句话描述你的约球需求"
          placeholder="例如：周五晚上想约 18 个人打球，新手多一点，最好能同时开两场"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="button" className="btn primary" disabled={parsing} onClick={() => onParse(text)}>
          {parsing ? '解析中…' : 'AI 解析需求'}
        </button>
      </div>

      <div className="examples">
        {EXAMPLES.map((example) => (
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
                {intent.source === 'llm'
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

      <div className="controls">
        <label className="field">
          预计到场人数
          <input
            type="number"
            min={4}
            max={36}
            value={draft.targetPlayers}
            onChange={(event) => onChange({ targetPlayers: Number(event.target.value) })}
          />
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
        <div className="field">
          可用场地
          <div className="courts">
            {COURTS.map((court) => (
              <button
                type="button"
                key={court.id}
                className={`court-toggle ${draft.courtIds.includes(court.id) ? 'on' : ''}`}
                aria-pressed={draft.courtIds.includes(court.id)}
                onClick={() => toggleCourt(court.id)}
              >
                {court.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <details style={{ marginTop: 14 }}>
        <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--muted)' }}>
          水平结构与位置偏好（可选，影响分队均衡）
        </summary>
        <div className="field-row" style={{ marginTop: 12 }}>
          {(Object.keys(SKILL_LABELS) as SkillLevel[]).map((level) => (
            <label className="field" key={level}>
              {SKILL_LABELS[level]}人数
              <input
                type="number"
                min={0}
                max={36}
                value={draft.skillMix[level]}
                onChange={(event) => onChange({ skillMix: { ...draft.skillMix, [level]: Number(event.target.value) } })}
              />
            </label>
          ))}
        </div>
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
                    positionPrefs: { ...draft.positionPrefs, [position.id]: Number(event.target.value) },
                  })
                }
              />
            </div>
          ))}
        </div>
      </details>

      <PlanView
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
  );
}
