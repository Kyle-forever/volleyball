import './Splash.css';
import { useEffect, useRef, useState } from 'react';
import { SPORT_COLORS, SPORT_ORDER } from '../domain/sportTheme';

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

// 六项运动各占一段弧，顺序与颜色来自共享主视觉配置。
const SEGMENT = 100 / SPORT_ORDER.length;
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
    const leaveAt = reduce ? 0 : 700;
    const finishAt = reduce ? 30 : 1160;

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
        {SPORT_ORDER.map((sport, index) => (
          <span
            key={sport}
            className="splash__ripple"
            style={{ color: SPORT_COLORS[sport], animationDelay: `${index * 45}ms` }}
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
        <span className="splash__ring" aria-hidden="true">
          <svg className="orbit-track" viewBox="0 0 240 240">
            <circle className="splash__track" cx="120" cy="120" r="106" />
          </svg>
          <svg className="orbit-colors" viewBox="0 0 240 240">
            <g transform="rotate(-90 120 120)">
              {SPORT_ORDER.map((sport, index) => (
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
          </svg>
          <svg className="orbit-dots" viewBox="0 0 240 240">
            {SPORT_ORDER.map((sport, index) => {
              const angle = (((index + 0.5) * SEGMENT * 3.6 - 90) * Math.PI) / 180;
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
            <circle className="splash__core" cx="120" cy="120" r="34" />
          </svg>
        </span>
      </button>
    </div>
  );
}
