const STORAGE_PREFIX = 'yqj-recommendation-dismissed-v1:';
const MAX_DISMISSED = 50;

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

/** 读取用户点过“暂不感兴趣”的球局，避免反复推荐同一场。 */
export function loadDismissedRecommendationIds(userId: string): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function saveDismissedRecommendationIds(userId: string, ids: readonly string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const unique = Array.from(new Set(ids)).slice(0, MAX_DISMISSED);
    localStorage.setItem(storageKey(userId), JSON.stringify(unique));
  } catch {
    /* 本地存储不可用时只影响刷新后的记忆 */
  }
}
