import { describeWeatherCode, windDirectionLabel, type CurrentWeather } from '../data/weather';
import { formatDayTime } from '../domain/draft';
import { formatWindowTime, verdictLabel, type AlternativeWindow, type WeatherAssessment } from '../domain/weather';

interface WeatherCardProps {
  current: CurrentWeather | null;
  assessment: WeatherAssessment;
  loading: boolean;
  error: string;
  alternatives: AlternativeWindow[];
  onRefresh: () => void;
  onPickTime: (iso: string) => void;
}

const ICONS: Record<string, string> = {
  晴: '☀',
  多云: '⛅',
  雾: '🌫',
  有雨: '🌧',
  有阵雨: '🌦',
  有雪: '🌨',
  雷雨: '⛈',
};

export function WeatherCard({
  current,
  assessment,
  loading,
  error,
  alternatives,
  onRefresh,
  onPickTime,
}: WeatherCardProps) {
  const condition = current ? describeWeatherCode(current.weatherCode) : '—';
  const window = assessment.window;
  const tone = assessment.verdict === 'good' ? 'good' : assessment.verdict === 'caution' ? 'caution' : 'bad';

  return (
    <details className={`weather weather--${tone}`} aria-label="球局时段天气与风况">
      <summary className="weather-bar">
        <span className="weather-kicker">球局时段 · 室外天气</span>
        <span className="weather-icon" aria-hidden="true">
          {ICONS[condition] ?? '☀'}
        </span>
        <span className="weather-temp">
          {current ? Math.round(current.temperature) : '--'}°<small>{condition}</small>
        </span>
        <span className={`verdict ${tone}`}>{loading ? '评估中' : verdictLabel(assessment.verdict)}</span>
        <span className="weather-meta">
          <span>
            风速 <b>{window ? Math.round(window.maxWind) : '--'}</b> km/h
          </span>
          <span>
            阵风 <b>{window ? Math.round(window.maxGust) : '--'}</b> km/h
          </span>
          <span>
            降雨 <b>{window ? Math.round(window.maxPrecip) : '--'}%</b>
          </span>
          <span>
            时段 <b>{window ? `${formatWindowTime(window.startISO)}–${formatWindowTime(window.endISO)}` : '--'}</b>
          </span>
        </span>
        <span className="weather-status">
          {loading ? '预报加载中…' : error ? '天气暂不可用' : '实时预报'}
          {!loading && !error && current?.updatedAt ? ` · ${current.updatedAt.slice(11, 16)} 更新` : ''}
        </span>
        <span className="weather-toggle">风况详情</span>
      </summary>

      <div className="weather-body">
        <ul className="weather-reasons">
          {assessment.reasons.slice(0, 2).map((reason) => (
            <li key={reason}>· {reason}</li>
          ))}
          {current ? (
            <li>
              · 体感 {Math.round(current.apparent)}°，
              {windDirectionLabel(current.direction)}
            </li>
          ) : null}
        </ul>

        <div className="weather-alt">
          {alternatives.length > 0 ? (
            <>
              更稳的时段：
              {alternatives.map((option) => (
                <button key={option.window.startISO} type="button" onClick={() => onPickTime(option.window.startISO)}>
                  {formatDayTime(option.window.startISO)}（{verdictLabel(option.assessment.verdict)}）
                </button>
              ))}
            </>
          ) : (
            <button type="button" onClick={onRefresh}>
              ↻ 重新获取天气与风况
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
