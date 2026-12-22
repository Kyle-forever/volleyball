import type { CSSProperties } from 'react';
import { SPORTS, type SportId } from '../domain/sports';
import { SPORT_COLORS, SPORT_ORDER } from '../domain/sportTheme';
import type { GameRecommendation } from '../domain/userInsights';
import { RecommendationCard } from './RecommendationCard';

interface SportLandingProps {
  onPick: (sport: SportId, origin?: DOMRect) => void;
  recommendation?: GameRecommendation | null;
  onOpenRecommendation?: (gameId: string) => void;
  onDismissRecommendation?: (gameId: string) => void;
}

const SPORT_ART: Record<SportId, string> = {
  volleyball: 'volleyball',
  football: 'football',
  basketball: 'basketball',
  tableTennis: 'table-tennis',
  tennis: 'tennis',
  badminton: 'badminton',
};

export function sportArtUrl(sport: SportId) {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}images/sports/${SPORT_ART[sport]}.png?v=2`;
}

/** 运动母页面：先收拢兴趣，再进入对应运动的子页面。 */
export function SportLanding({
  onPick,
  recommendation,
  onOpenRecommendation,
  onDismissRecommendation,
}: SportLandingProps) {
  return (
    <section className="landing" aria-labelledby="sport-landing-title">
      <div className="landing__head">
        <div className="landing__eyebrow">野球局 · 校园运动约球</div>
        <h1 id="sport-landing-title">
          附近有球局，
          <br />
          就差一个你。
        </h1>
        <p>先选一项想打的运动，看看附近正在约的局，也可以顺手发起一场。</p>
      </div>

      {recommendation && onOpenRecommendation && onDismissRecommendation && (
        <RecommendationCard
          recommendation={recommendation}
          onOpen={() => onOpenRecommendation(recommendation.gameId)}
          onDismiss={() => onDismissRecommendation(recommendation.gameId)}
        />
      )}

      <ul className="sport-grid" aria-label="选择运动">
        {SPORT_ORDER.map((sport) => (
          <li key={sport}>
            <button
              type="button"
              className="sport-card"
              data-sport={sport}
              style={{ '--sport-color': SPORT_COLORS[sport] } as CSSProperties}
              aria-label={`进入${SPORTS[sport].label}球局`}
              onClick={(event) => onPick(sport, event.currentTarget.getBoundingClientRect())}
            >
              <span className="sport-card__name">{SPORTS[sport].label}</span>
              <span className="sport-card__arrow" aria-hidden="true">
                →
              </span>
              <img
                className="sport-card__logo"
                src={sportArtUrl(sport)}
                alt=""
                width={321}
                height={321}
                loading="lazy"
                decoding="async"
              />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
