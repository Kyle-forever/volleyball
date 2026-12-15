/**
 * 运行时配置。
 * 说明：Supabase 的 publishable/anon key 本来就是给浏览器用的，安全性由 RLS 保证；
 * 真正的服务端密钥（LLM key、service_role）只放在 Edge Function 的环境变量里。
 */
const DEFAULT_SUPABASE_URL = 'https://izxmfbwigzxqwcftlfhj.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_c4Y9JuD7PsfMZFW8MXLugg_PmbJ6ZiS';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? DEFAULT_SUPABASE_URL).trim();
export const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? DEFAULT_SUPABASE_KEY).trim();

/** Supabase Edge Function 地址；默认启用，可用环境变量覆盖。 */
const DEFAULT_INTENT_ENDPOINT = `${SUPABASE_URL}/functions/v1/parse-intent`;
export const INTENT_ENDPOINT = (import.meta.env.VITE_INTENT_ENDPOINT ?? DEFAULT_INTENT_ENDPOINT).trim();

/** 球场坐标（可在 .env 覆盖，避免把具体校区写死）。 */
export const WEATHER_LAT = Number(import.meta.env.VITE_WEATHER_LAT ?? '40.16');
export const WEATHER_LON = Number(import.meta.env.VITE_WEATHER_LON ?? '116.29');

export const CLOUD_ENABLED = Boolean(SUPABASE_URL && SUPABASE_KEY);

