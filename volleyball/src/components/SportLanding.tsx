import type { CSSProperties } from 'react';
import { SPORTS, type SportId } from '../domain/sports';
import { SPORT_COLORS, SPORT_ORDER, SPORT_TAGLINES } from '../domain/sportTheme';

interface SportLandingProps {
  onPick: (sport: SportId) => void;
}

/** 运动母页面：先收拢兴趣，再进入对应运动的子页面。 */
export function SportLanding({ onPick }: SportLandingProps) {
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

      <ul className="sport-grid" aria-label="选择运动">
        {SPORT_ORDER.map((sport, index) => (
          <li key={sport}>
            <button
              type="button"
              className="sport-card"
              data-sport={sport}
              style={{ '--sport-color': SPORT_COLORS[sport] } as CSSProperties}
              onClick={() => onPick(sport)}
            >
              <span className="sport-card__top" aria-hidden="true">
                <span className="sport-card__dot" />
                <span className="sport-card__num">{String(index + 1).padStart(2, '0')}</span>
              </span>
              <span className="sport-card__name">{SPORTS[sport].label}</span>
              <span className="sport-card__tagline">{SPORT_TAGLINES[sport]}</span>
              <span className="sport-card__go" aria-hidden="true">
                进入球局 <b>→</b>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <p className="landing__hint">选中运动后，球局列表和组局方案都会按这项运动来展示。</p>
    </section>
  );
}
