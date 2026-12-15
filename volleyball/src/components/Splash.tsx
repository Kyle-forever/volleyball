import { useEffect, useRef, useState } from 'react';
import type { SportId } from '../domain/sports';

const SPLASH_KEY = 'yqj:splash-seen';

/** 同一个标签页里只播一次，刷新不重复打扰；隐私模式写不进存储时照常播放。 */
export function hasSeenSplash(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(SPLASH_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberSplash(): void {
  try {
    window.sessionStorage.setItem(SPLASH_KEY, '1');
  } catch {
    // 存储不可用时静默跳过
  }
}

// 六项运动各占一段弧。颜色表按 SportId 约束，新增运动时类型检查会提醒补齐。
const SPORT_COLORS: Record<SportId, string> = {
  volleyball: '#f2c14e',
  football: '#6fcf97',
  basketball: '#f2994a',
  tableTennis: '#eb5757',
  tennis: '#d4e157',
  badminton: '#56c2e6',
};

const RING_ORDER: SportId[] = [
  'volleyball',
  'football',
  'basketball',
  'tableTennis',
  'tennis',
  'badminton',
];

const SEGMENT = 100 / RING_ORDER.length;
const SEGMENT_GAP = 3.4;

export function Splash({ onFinish }: { onFinish: () => void }) {
  const [burst, setBurst] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const started = useRef(false);
  const timers = useRef<number[]>([]);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const pending = timers.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    buttonRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      for (const timer of pending) window.clearTimeout(timer);
    };
  }, []);

  const enter = () => {
    if (started.current) return;
    started.current = true;
    rememberSplash();

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const leaveAt = reduce ? 120 : 900;
    const finishAt = reduce ? 380 : 1450;

    setBurst(true);
    timers.current.push(
      window.setTimeout(() => setLeaving(true), leaveAt),
      window.setTimeout(() => onFinish(), finishAt),
    );
  };

  return (
    <div
      className={`splash${burst ? ' is-burst' : ''}${leaving ? ' is-leaving' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="进入野球局"
    >
      <div className="splash__flash" aria-hidden="true" />

      <div className="splash__ripples" aria-hidden="true">
        {RING_ORDER.map((sport, index) => (
          <span
            key={sport}
            className="splash__ripple"
            style={{ color: SPORT_COLORS[sport], animationDelay: `${index * 55}ms` }}
          />
        ))}
      </div>

      <button
        ref={buttonRef}
        className="splash__button"
        type="button"
        aria-label="进入野球局"
        onClick={enter}
        onKeyDown={(event) => {
          if (event.key === 'Tab') event.preventDefault();
        }}
      >
        <svg className="splash__ring" viewBox="0 0 240 240" aria-hidden="true">
          <circle className="splash__track" cx="120" cy="120" r="106" />
          <g className="splash__segments">
            <g transform="rotate(-90 120 120)">
              {RING_ORDER.map((sport, index) => (
                <circle
                  key={sport}
                  className="splash__seg"
                  cx="120"
                  cy="120"
                  r="90"
                  pathLength={100}
                  stroke={SPORT_COLORS[sport]}
                  strokeDasharray={`${SEGMENT - SEGMENT_GAP} ${100 - SEGMENT + SEGMENT_GAP}`}
                  strokeDashoffset={-index * SEGMENT}
                />
              ))}
            </g>
          </g>
          <g className="splash__dots">
            {RING_ORDER.map((sport, index) => {
              const angle =
                (((index + 0.5) * SEGMENT * 3.6 - 90) * Math.PI) / 180;
              return (
                <circle
                  key={sport}
                  className="splash__dot"
                  cx={120 + Math.cos(angle) * 66}
                  cy={120 + Math.sin(angle) * 66}
                  r={3.2}
                  fill={SPORT_COLORS[sport]}
                />
              );
            })}
          </g>
          <circle className="splash__core" cx="120" cy="120" r="34" />
        </svg>
      </button>
    </div>
  );
}
