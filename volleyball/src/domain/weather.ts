/** 天气决策：把“风速/阵风/降雨”变成可解释的开局建议。纯函数，便于测试。 */

export interface HourlySeries {
  time: string[];
  temperature?: number[];
  wind: number[];
  gust: number[];
  precip: number[];
  updatedAt?: string;
}

export interface WindowSample {
  time: string;
  temperature?: number;
  wind: number;
  gust: number;
  precip: number;
}

export interface WeatherWindow {
  startISO: string;
  endISO: string;
  samples: WindowSample[];
  maxWind: number;
  maxGust: number;
  maxPrecip: number;
}

export type WeatherVerdict = 'good' | 'caution' | 'reschedule';

export interface WeatherFactor {
  label: string;
  value: string;
  tone: 'good' | 'warn' | 'bad';
}

export interface WeatherAssessment {
  verdict: WeatherVerdict;
  headline: string;
  reasons: string[];
  factors: WeatherFactor[];
  window: WeatherWindow | null;
  score: number;
}

/**
 * 阈值说明（可在后续用真实球局数据校准）：
 * - 排球对风敏感，发球、二传和高球轨迹在 5 m/s（约 18 km/h）以上开始明显受影响；
 * - 阵风比平均风速更关键，30 km/h 以上高球会飘，40 km/h 以上不建议室外；
 * - 降雨概率 60% 以上直接建议改期。
 * 这些数字集中在这里，方便根据校队/球友反馈调整，而不是散落在 UI 里。
 */
export const WEATHER_THRESHOLDS = {
  wind: { good: 18, caution: 25 },
  gust: { good: 30, caution: 40 },
  precip: { good: 30, caution: 60 },
} as const;

export function verdictLabel(verdict: WeatherVerdict): string {
  if (verdict === 'good') return '适合开局';
  if (verdict === 'caution') return '谨慎确认';
  return '建议改期';
}

function normalizeTime(value: string): string {
  return value.slice(0, 16);
}

function toDate(value: string): Date {
  return new Date(value);
}

/** 取球局时段内的预报样本（含开始所在小时，不含结束时刻）。 */
export function sliceWindow(series: HourlySeries, startISO: string, durationMin: number): WeatherWindow | null {
  const start = toDate(startISO);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + durationMin * 60_000);
  // 从开始时刻所在的小时算起：19:30 开球也要把 19:00 的预报纳入判断。
  const windowStart = new Date(start);
  windowStart.setMinutes(0, 0, 0);
  const samples: WindowSample[] = [];
  for (let index = 0; index < series.time.length; index += 1) {
    const raw = series.time[index];
    if (!raw) continue;
    const time = toDate(raw);
    if (Number.isNaN(time.getTime())) continue;
    if (time.getTime() < windowStart.getTime()) continue;
    if (time.getTime() > end.getTime()) break;
    samples.push({
      time: normalizeTime(raw),
      temperature: series.temperature?.[index],
      wind: series.wind[index] ?? 0,
      gust: series.gust[index] ?? 0,
      precip: series.precip[index] ?? 0,
    });
  }
  if (samples.length === 0) return null;
  return {
    startISO: normalizeTime(startISO),
    endISO: normalizeTime(
      `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(
        2,
        '0',
      )}T${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`,
    ),
    samples,
    maxWind: Math.max(...samples.map((sample) => sample.wind)),
    maxGust: Math.max(...samples.map((sample) => sample.gust)),
    maxPrecip: Math.max(...samples.map((sample) => sample.precip)),
  };
}

export function assessWeather(
  window: WeatherWindow | null,
  sport: import('./sports').SportId = 'volleyball',
): WeatherAssessment {
  if (!window) {
    return {
      verdict: 'caution',
      headline: '暂时拿不到这个时段的预报',
      reasons: ['预报还没覆盖到该时段，建议出发前再看一次'],
      factors: [],
      window: null,
      score: 0,
    };
  }
  const { precip } = WEATHER_THRESHOLDS;
  const sensitive = sport === 'badminton' || sport === 'tableTennis';
  const wind = sensitive ? { good: 8, caution: 15 } : WEATHER_THRESHOLDS.wind;
  const gust = sensitive ? { good: 15, caution: 25 } : WEATHER_THRESHOLDS.gust;
  const reasons: string[] = [];
  const factors: WeatherFactor[] = [];

  const windTone: WeatherFactor['tone'] =
    window.maxWind >= wind.caution ? 'bad' : window.maxWind >= wind.good ? 'warn' : 'good';
  const gustTone: WeatherFactor['tone'] =
    window.maxGust >= gust.caution ? 'bad' : window.maxGust >= gust.good ? 'warn' : 'good';
  const precipTone: WeatherFactor['tone'] =
    window.maxPrecip >= precip.caution ? 'bad' : window.maxPrecip >= precip.good ? 'warn' : 'good';

  factors.push({
    label: '风速',
    value: `${Math.round(window.maxWind)} km/h`,
    tone: windTone,
  });
  factors.push({
    label: '阵风',
    value: `${Math.round(window.maxGust)} km/h`,
    tone: gustTone,
  });
  factors.push({
    label: '降雨概率',
    value: `${Math.round(window.maxPrecip)}%`,
    tone: precipTone,
  });

  const bad = windTone === 'bad' || gustTone === 'bad' || precipTone === 'bad';
  const low = Math.min(...window.samples.map(s => Number.isFinite(s.temperature) ? s.temperature! : Infinity));
  const cold = low <= 0;
  if (cold) {
    reasons.push(`时段最低 ${Math.round(low)}°C，建议优先考虑室内场地`);
    factors.push({label:'最低气温', value: Math.round(low)+'°C', tone:'warn'});
  }
  const warn = cold || windTone === 'warn' || gustTone === 'warn' || precipTone === 'warn';

  if (gustTone === 'bad') reasons.push(`阵风最高 ${Math.round(window.maxGust)} km/h，高球会明显发飘`);
  if (windTone === 'bad') reasons.push(`持续风速 ${Math.round(window.maxWind)} km/h，球的落点和线路可能受影响`);
  if (precipTone === 'bad') reasons.push(`降雨概率 ${Math.round(window.maxPrecip)}%，场地湿滑风险高`);
  if (!bad && gustTone === 'warn') reasons.push(`阵风 ${Math.round(window.maxGust)} km/h，建议选避风场地`);
  if (!bad && windTone === 'warn') reasons.push(`风速 ${Math.round(window.maxWind)} km/h，属于可打但需要留意的范围`);
  if (!bad && precipTone === 'warn') reasons.push(`降雨概率 ${Math.round(window.maxPrecip)}%，建议出发前再确认一次`);
  if (!bad && !warn) reasons.push('风速、阵风与降雨都在舒适范围');

  const verdict: WeatherVerdict = bad ? 'reschedule' : warn ? 'caution' : 'good';
  const headline =
    verdict === 'good'
      ? '风况平稳，适合开局'
      : verdict === 'caution'
        ? '室外条件需确认'
        : '室外条件不佳，建议改期';

  let score = cold ? 75 : 100;
  score -= Math.max(0, window.maxGust - gust.good) * 1.6;
  score -= Math.max(0, window.maxWind - wind.good) * 1.8;
  score -= Math.max(0, window.maxPrecip - precip.good) * 0.8;
  score = Math.max(0, Math.min(100, Math.round(score)));

  return { verdict, headline, reasons, factors, window, score };
}

export interface AlternativeWindow {
  window: WeatherWindow;
  assessment: WeatherAssessment;
}

/** 在原定时间前后 48 小时内找两个更稳的时段，供“改期”选择。 */
export function findAlternativeWindows(
  series: HourlySeries,
  startISO: string,
  durationMin: number,
  maxCount = 2,
  sport: import('./sports').SportId = 'volleyball',
): AlternativeWindow[] {
  const original = toDate(startISO);
  if (Number.isNaN(original.getTime()) || series.time.length === 0) return [];
  const first = toDate(series.time[0] ?? '');
  const horizon = original.getTime() + 48 * 3_600_000;
  const candidates: AlternativeWindow[] = [];

  for (let index = 0; index < series.time.length; index += 1) {
    const raw = series.time[index];
    if (!raw) continue;
    const time = toDate(raw);
    if (Number.isNaN(time.getTime())) continue;
    if (time.getTime() < Math.max(first.getTime(), Date.now())) continue;
    if (time.getTime() > horizon) break;
    if (Math.abs(time.getTime() - original.getTime()) < 3 * 3_600_000) continue;
    const window = sliceWindow(series, raw, durationMin);
    if (!window) continue;
    const assessment = assessWeather(window, sport);
    if (assessment.verdict === 'reschedule') continue;
    candidates.push({ window, assessment });
  }

  candidates.sort(
    (a, b) => b.assessment.score - a.assessment.score || a.window.startISO.localeCompare(b.window.startISO),
  );
  const picked: AlternativeWindow[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const day = candidate.window.startISO.slice(0, 10);
    if (seen.has(day) && picked.length >= 1) continue;
    picked.push(candidate);
    seen.add(day);
    if (picked.length >= maxCount) break;
  }
  return picked;
}

export function formatWindowTime(iso: string): string {
  const date = toDate(iso);
  if (Number.isNaN(date.getTime())) return '--';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
