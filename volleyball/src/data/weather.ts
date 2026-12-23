import type { HourlySeries } from '../domain/weather';
import { WEATHER_LAT, WEATHER_LON } from './config';

export interface CurrentWeather {
  temperature: number;
  apparent: number;
  weatherCode: number;
  wind: number;
  gust: number;
  direction: number;
  updatedAt: string;
}

export interface Forecast {
  series: HourlySeries;
  current: CurrentWeather | null;
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    weather_code?: number;
    wind_speed_10m?: number;
    wind_gusts_10m?: number;
    wind_direction_10m?: number;
    time?: string;
  };
  hourly?: {
    time?: string[];
    wind_speed_10m?: number[];
    wind_gusts_10m?: number[];
    temperature_2m?: number[];
    precipitation_probability?: number[];
  };
}

export function describeWeatherCode(code: number): string {
  if (code === 0) return '晴';
  if (code < 3) return '多云';
  if (code < 50) return '雾';
  if (code < 70) return '有雨';
  if (code < 80) return '有阵雨';
  if (code < 90) return '有雪';
  return '雷雨';
}

/** 构造 Open-Meteo 请求地址；时区固定为 Asia/Shanghai。 */
export function forecastUrl(lat = WEATHER_LAT, lon = WEATHER_LON): string {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m',
    hourly: 'temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation_probability',
    forecast_days: '3',
    timezone: 'Asia/Shanghai',
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

/** Open-Meteo 免费接口，无需 key；时区固定为 Asia/Shanghai，返回本地小时序列。 */
export async function fetchForecast(lat = WEATHER_LAT, lon = WEATHER_LON, signal?: AbortSignal): Promise<Forecast> {
  const response = await fetch(forecastUrl(lat, lon), { signal });
  if (!response.ok) throw new Error(`天气接口返回 ${response.status}`);
  const payload = (await response.json()) as OpenMeteoResponse;
  const hourly = payload.hourly;
  if (!hourly?.time || !hourly.wind_speed_10m || !hourly.wind_gusts_10m) {
    throw new Error('天气接口缺少小时数据');
  }
  const series: HourlySeries = {
    time: hourly.time,
    temperature: hourly.temperature_2m,
    wind: hourly.wind_speed_10m,
    gust: hourly.wind_gusts_10m,
    precip: hourly.precipitation_probability ?? hourly.time.map(() => 0),
    updatedAt: payload.current?.time,
  };
  const current = payload.current
    ? {
        temperature: payload.current.temperature_2m ?? 0,
        apparent: payload.current.apparent_temperature ?? 0,
        weatherCode: payload.current.weather_code ?? 0,
        wind: payload.current.wind_speed_10m ?? 0,
        gust: payload.current.wind_gusts_10m ?? 0,
        direction: payload.current.wind_direction_10m ?? 0,
        updatedAt: payload.current.time ?? new Date().toISOString(),
      }
    : null;
  return { series, current };
}

const DIRECTIONS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

export function windDirectionLabel(degrees: number): string {
  const index = Math.round(degrees / 45) % 8;
  return `${DIRECTIONS[index] ?? '北'}风`;
}
