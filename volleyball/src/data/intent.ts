import { COURTS, type CourtId, type Draft } from '../domain/types';
import { parseIntentLocal, type IntentResult } from '../domain/intent';
import { INTENT_ENDPOINT } from './config';

interface RemoteIntent {
  patch?: unknown;
  understood?: unknown;
  uncertainty?: unknown;
  confidence?: unknown;
}

const ALLOWED_KEYS = new Set(['title', 'startsAt', 'durationMin', 'courtIds', 'targetPlayers', 'skillMix']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** LLM 的输出必须过这一层白名单，非法字段直接丢弃，避免脏数据进求解器。 */
function sanitizePatch(raw: unknown): Partial<Draft> {
  if (!isRecord(raw)) return {};
  const patch: Partial<Draft> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ALLOWED_KEYS.has(key)) continue;
    if (key === 'title' && typeof value === 'string') {
      const title = value.trim().slice(0, 40);
      if (title.length >= 2) patch.title = title;
    }
    if (key === 'startsAt' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
      patch.startsAt = value;
    }
    if (key === 'durationMin' && typeof value === 'number' && Number.isFinite(value)) {
      patch.durationMin = Math.round(value);
    }
    if (key === 'targetPlayers' && typeof value === 'number' && Number.isFinite(value)) {
      patch.targetPlayers = Math.round(value);
    }
    if (key === 'courtIds' && Array.isArray(value)) {
      const ids = value.filter((item): item is CourtId => COURTS.some((court) => court.id === item));
      if (ids.length > 0) patch.courtIds = ids;
    }
    if (key === 'skillMix' && isRecord(value)) {
      const mix = {
        newbie: Number(value.newbie ?? 0),
        casual: Number(value.casual ?? 0),
        advanced: Number(value.advanced ?? 0),
      };
      if (Object.values(mix).every((item) => Number.isFinite(item) && item >= 0)) patch.skillMix = mix;
    }
  }
  return patch;
}

function toStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 8) : [];
}

/**
 * 双重解析：优先调用 Edge Function 上的 LLM；超时、报错或未配置时自动回退本地解析。
 * 这条回退链路保证“断网也能演示”，也避免把 AI 变成单点故障。
 */
export async function parseIntent(text: string, now = new Date()): Promise<IntentResult> {
  const local = parseIntentLocal(text, now);
  if (!INTENT_ENDPOINT) return local;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(INTENT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, now: now.toISOString() }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`意图服务返回 ${response.status}`);
    const payload = (await response.json()) as RemoteIntent;
    const patch = sanitizePatch(payload.patch);
    if (Object.keys(patch).length === 0) throw new Error('意图服务没有返回可用字段');
    const confidence = typeof payload.confidence === 'number' ? Math.min(1, Math.max(0, payload.confidence)) : 0.7;
    return {
      patch,
      understood: toStringList(payload.understood).length > 0 ? toStringList(payload.understood) : local.understood,
      uncertainty: toStringList(payload.uncertainty),
      confidence,
      source: 'llm',
    };
  } catch {
    return {
      ...local,
      uncertainty: [...local.uncertainty, 'AI 服务暂时不可用，已用本地解析保证可用'],
    };
  } finally {
    window.clearTimeout(timer);
  }
}
