import { formatDayTime } from '../domain/draft';
import type { GameRecommendation } from '../domain/userInsights';

interface RecommendationCardProps {
  recommendation: GameRecommendation;
  onOpen: () => void;
  onDismiss: () => void;
}

export function RecommendationCard({ recommendation, onOpen, onDismiss }: RecommendationCardProps) {
  return (
    <section className="recommendation-card" aria-label="为你推荐的球局">
      <div className="recommendation-card__body">
        <span className="recommendation-card__eyebrow">懂你的野球局</span>
        <h2>{recommendation.headline}</h2>
        <p className="recommendation-card__reason">{recommendation.reason}</p>
        <div className="recommendation-card__meta">
          <span>{recommendation.gameTitle}</span>
          <span>{formatDayTime(recommendation.startsAt, new Date())}</span>
          {recommendation.venue && <span>⌖ {recommendation.venue}</span>}
        </div>
      </div>
      <div className="recommendation-card__actions">
        <button type="button" className="btn primary" onClick={onOpen}>
          查看球局
        </button>
        <button type="button" className="btn" onClick={onDismiss}>
          暂不感兴趣
        </button>
      </div>
    </section>
  );
}
