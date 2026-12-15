import { useState, useEffect } from 'react';
import type { Game, SessionUser } from '../data/games';
import type { Draft } from '../domain/types';
import { COURT_LABELS } from '../domain/types';
import { formatDayTime } from '../domain/draft';
import { pickGame, nextOutdoorTime } from '../domain/sportGuide';
import { assessWeather, sliceWindow, type HourlySeries } from '../domain/weather';
import { explainFeasibility } from '../data/feasibility';
import './SportGuide.css';

type Props = {
  games: Game[];
  loaded: boolean;
  demo: boolean;
  user: SessionUser | null;
  series: HourlySeries | null;
  draft: Draft;
  onAuth: () => void;
  onTime: (iso: string) => void;
};

export function SportGuide({ games, loaded, demo, user, series, draft, onAuth, onTime }: Props) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const pick = pickGame(games, user, series, now);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ key: '', text: '' });
  if (!loaded) return <p role="status">正在查看排球场次和空位…</p>;
  const key = JSON.stringify([user?.id, pick?.game.id, pick?.estimate]);
  async function analyze() {
    if (!user) return onAuth();
    if (!pick) return;
    setBusy(true);
    try {
      setResult({ key, text: await explainFeasibility(pick.estimate) });
    } catch {
      setResult({ key, text: 'AI 暂时没有响应，仍可查看上面的本地建议。' });
    } finally {
      setBusy(false);
    }
  }
  const time = (iso: string) => formatDayTime(iso, new Date(now));
  const draftWeather = assessWeather(
    series ? sliceWindow(series, draft.startsAt, draft.durationMin) : null,
    'volleyball',
  );
  const weather = pick?.weather ?? draftWeather;
  const indoor = pick ? pick.game.indoor : draft.indoor;
  const caution = !indoor && weather.window && weather.verdict !== 'good';
  const expired = !(Date.parse(draft.startsAt) > now);
  const suggestion =
    !pick && !indoor && (expired || caution) ? nextOutdoorTime(series, draft.durationMin, now) : undefined;
  const openPlanner = () => {
    if (suggestion) onTime(suggestion);
    document.getElementById('planner')?.scrollIntoView({ block: 'start' });
  };
  const title = pick
    ? (pick.joined ? '你已报名' : '可报名') +
      ' · ' +
      time(pick.game.startsAt) +
      ' ' +
      (pick.game.venue || COURT_LABELS[pick.game.court])
    : suggestion
      ? '试试' + time(suggestion) + '开局'
      : expired
        ? '换个时间发起排球局'
        : caution
          ? '开局前，先确认室外条件'
          : '还没有合适的局？你来发起';
  const gaps = pick?.estimate.positions?.gaps ?? [];
  const note = pick
    ? [
        pick.game.title + '，已报 ' + pick.estimate.registered + '/' + pick.estimate.target + ' 人。',
        pick.role
          ? '你偏好的' + pick.role + '可以补位。'
          : gaps.length && pick.estimate.missing
            ? gaps.length > 3
              ? '还有多个位置待补，报名时可选你偏好的位置。'
              : '可优先协调' + gaps.map((g) => g.position).join('、') + '。'
            : '',
      ].join('')
    : suggestion
      ? '暂无可加入的场次，建议时段风雨较小。只调整草稿时间，确认后再发布。'
      : expired
        ? '草稿的开球时间已过，选一个新的时间再发布。'
        : '草稿为' + time(draft.startsAt) + '，预计 ' + draft.targetPlayers + ' 人，可用一句话调整。';
  const conditions = indoor
    ? '室内场地，不受室外风雨影响。'
    : !weather.window
      ? '暂无该时段预报，出发前请再确认。'
      : caution
        ? (suggestion ? '原时段：' : '') + weather.reasons.join('。')
        : '预计阵风 ' +
          Math.round(weather.window.maxGust) +
          ' km/h，降雨概率 ' +
          Math.round(weather.window.maxPrecip) +
          '%。';
  return (
    <section className="sport-guide" aria-label="排球运动助理">
      <div className="sg-copy">
        <div className="sg-label">
          <span aria-hidden="true">✦</span> AI 运动助理{' '}
          <small>
            {demo ? '演示数据' : '本地建议'} · {pick?.joined ? '我的日程' : pick ? '找球局' : '组局草稿'}
          </small>
        </div>
        <h2>{title}</h2>
        <p>{note}</p>
        {!(expired && !pick) && <p className={caution ? 'sg-warn' : ''}>{conditions}</p>}
      </div>
      <div className="sg-actions">
        {pick ? (
          <>
            <a className="btn primary" href={'#game=' + encodeURIComponent(pick.game.id)}>
              查看球局 →
            </a>
            {!demo && (
              <button type="button" className="btn" disabled={busy} onClick={analyze}>
                {busy ? '分析中…' : user ? 'AI 分析' : '登录后用 AI 分析'}
              </button>
            )}
          </>
        ) : (
          <button type="button" className="btn primary" onClick={openPlanner}>
            {suggestion ? '采用时间并编辑' : '编辑组局方案'} →
          </button>
        )}
      </div>
      {pick && result.key === key && (
        <p role="status" className="sg-result">
          {result.text}
        </p>
      )}
    </section>
  );
}
