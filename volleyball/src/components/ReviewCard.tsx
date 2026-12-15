import { recommendNextSize, type ReviewSummary } from '../domain/session';

interface ReviewCardProps {
  summary: ReviewSummary;
  onReset: () => void;
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function ReviewCard({ summary, onReset }: ReviewCardProps) {
  const nextSize = recommendNextSize(summary);
  const sorted = [...summary.tallies].sort(
    (a, b) => Number(b.present) - Number(a.present) || b.played - a.played || a.name.localeCompare(b.name),
  );

  return (
    <div className="review">
      <div className="review-head">
        <div>
          <h3>本场复盘</h3>
          <p className="plan-sub">数据全部来自本次真实执行记录，不包含估计值</p>
        </div>
        <span className="plan-badge">{summary.executedRounds > 0 ? '已打完' : '未开打'}</span>
      </div>

      <div className="review-metrics">
        <div className="metric">
          <small>到场</small>
          <b>
            {summary.present}
            <em> / {summary.registered}</em>
          </b>
        </div>
        <div className="metric">
          <small>完成局次</small>
          <b>
            {summary.executedRounds}
            <em> / {summary.plannedRounds}</em>
          </b>
        </div>
        <div className="metric">
          <small>对局</small>
          <b>
            {summary.matches}
            <em> 场</em>
          </b>
        </div>
        <div className="metric">
          <small>上场公平差</small>
          <b>
            {summary.fairnessSpread}
            <em> 局</em>
          </b>
        </div>
        <div className="metric">
          <small>场地利用率</small>
          <b>{percent(summary.utilization)}</b>
        </div>
        <div className="metric">
          <small>平均等待</small>
          <b>
            {summary.averageWaitMinutes}
            <em> 分钟</em>
          </b>
        </div>
      </div>

      <table className="review-table">
        <caption className="plan-sub" style={{ textAlign: 'left', marginBottom: 8 }}>
          每人上场情况（按到场与上场次数排序）
        </caption>
        <thead>
          <tr>
            <th scope="col">球友</th>
            <th scope="col">队伍</th>
            <th scope="col">上场</th>
            <th scope="col">轮休</th>
            <th scope="col">等待</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((tally) => (
            <tr key={tally.id} className={tally.present ? '' : 'absent'}>
              <td>{tally.name}</td>
              <td>{tally.teamId}</td>
              <td>{tally.present ? `${tally.played} 局` : '未到场'}</td>
              <td>{tally.present ? `${tally.rested} 局` : '—'}</td>
              <td>{tally.present ? `${tally.waitedMinutes} 分钟` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="review-tips">
        {summary.suggestions.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>

      <div className="runner-actions">
        {nextSize > 0 && <span className="muted">下次可以直接按 {nextSize} 人发起，少一轮补人调整。</span>}
        <button type="button" className="btn" onClick={onReset}>
          重新开始本场
        </button>
      </div>
    </div>
  );
}
