import type { CSSProperties } from 'react';
import { SPORTS, type SportId } from '../domain/sports';
import { SPORT_COLORS } from '../domain/sportTheme';
import './PlannerEntry.css';

interface PlannerEntryProps {
  sport: SportId;
  onDemo: () => void;
  onOpen: () => void;
}

/** 运动页首屏的 AI 组局入口：把核心创新能力放在最前面，并提供免登录演示。 */
export function PlannerEntry({ sport, onDemo, onOpen }: PlannerEntryProps) {
  const label = SPORTS[sport].label;
  return (
    <section
      className="planner-entry"
      aria-labelledby="planner-entry-title"
      style={{ '--entry-accent': SPORT_COLORS[sport] } as CSSProperties}
    >
      <div className="planner-entry__main">
        <span className="planner-entry__eyebrow">
          <span aria-hidden="true">✦</span> AI 组局参谋 · 免登录可体验
        </span>
        <h2 id="planner-entry-title">一句话，把{label}这局组明白。</h2>
        <p>说出时间、人数和偏好，AI 会解析需求、核对天气与场地，并生成可解释、可修改的对阵与轮换方案。</p>
        <ul className="planner-entry__points" aria-label="组局能力">
          <li>一句话解析需求</li>
          <li>天气与场地校验</li>
          <li>可解释方案</li>
          <li>逐项可修改</li>
        </ul>
      </div>
      <div className="planner-entry__actions">
        <button type="button" className="btn primary" onClick={onDemo}>
          免登录体验完整组局 <span aria-hidden="true">→</span>
        </button>
        <button type="button" className="btn" onClick={onOpen}>
          进入 AI 组局参谋
        </button>
        <small>演示只生成草稿，不会发布球局。</small>
      </div>
    </section>
  );
}
