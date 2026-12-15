import { useState } from 'react';
import { explainFeasibility } from '../data/feasibility';
import type { FeasibilityEstimate } from '../domain/feasibility';

export function GameFeasibility({ estimate, signedIn, onAuth }: { estimate: FeasibilityEstimate; signedIn: boolean; onAuth: () => void }) {
  const [analysis, setAnalysis] = useState<{ snapshot: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const snapshot = JSON.stringify(estimate);
  const { positions, weather } = estimate;
  const verdict = {
    good: '适合开局',
    caution: '建议谨慎确认',
    reschedule: '建议改期',
    室内: '室内场地',
    无预报: '暂无该时段预报',
  }[weather.status];

  async function analyze() {
    setAnalysis(null);
    setBusy(true);
    try {
      setAnalysis({ snapshot, message: await explainFeasibility(estimate) });
    } catch (error) {
      setAnalysis({ snapshot, message: error instanceof Error ? error.message : 'AI 分析暂不可用。' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="game-feasibility" aria-labelledby="feasibility-title">
      <div className="game-feasibility-head">
        <div>
          <h2 id="feasibility-title">成局机会</h2>
          <p>规则估计 · 未经历史数据校准</p>
        </div>
        <strong>{estimate.percent}%</strong>
      </div>
      <ul>
        <li>
          报名 {estimate.registered}/{estimate.target} 人 ·{' '}
          {estimate.missing ? '还差 ' + estimate.missing + ' 人' : '人数已齐'}
        </li>
        {positions && (
          <li>
            位置可覆盖 {positions.covered}/{positions.required} 席
            {positions.gaps.length > 0 &&
              ' · 参考缺口 ' + positions.gaps.map((gap) => gap.position + ' ' + gap.count + ' 人').join('、')}
          </li>
        )}
        <li>
          天气 · {verdict}
          {weather.wind !== null &&
            ' · 风速 ' +
              Math.round(weather.wind) +
              ' km/h · 阵风 ' +
              Math.round(weather.gust ?? 0) +
              ' km/h · 降雨 ' +
              Math.round(weather.rain ?? 0) +
              '%'}
        </li>
      </ul>
      <div className="game-feasibility-ai">
        <button type="button" className="btn primary" disabled={busy} onClick={signedIn ? analyze : onAuth}>
          {busy ? '正在分析…' : signedIn ? '让 AI 分析' : '登录后使用 AI 分析'}
        </button>
        {analysis?.snapshot === snapshot && <p aria-live="polite">{analysis.message}</p>}
      </div>
    </section>
  );
}
