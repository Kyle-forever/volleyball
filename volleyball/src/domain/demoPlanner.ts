import { createDefaultDraft, nextSlot, normalizeDraft, sportDefaults, toLocalInput } from './draft';
import { mergeIntent, parseIntentLocal, type IntentResult } from './intent';
import { SPORTS, isRacketSport, type SportId } from './sports';
import type { Draft } from './types';

export interface PlannerDemo {
  text: string;
  draft: Draft;
  intent: IntentResult;
}

const DEMO_TEXT: Record<SportId, string> = {
  volleyball: '明晚 7 点半，约 18 个人打排球，新手多一点，最好能同时开两场',
  football: '明晚 8 点，10 人踢足球，新手多一点',
  basketball: '明晚 8 点，10 人打篮球，新手多一点',
  tableTennis: '周六下午 3 点，4 人打乒乓球双打',
  tennis: '周六下午 3 点，4 人打网球双打',
  badminton: '周六下午 3 点，4 人打羽毛球双打',
};

const DEMO_VENUE: Partial<Record<SportId, string>> = {
  football: '东区足球场',
  basketball: '西区篮球场',
  tableTennis: '体育馆乒乓球室',
  tennis: '东区网球场',
  badminton: '体育馆羽毛球馆',
};

const DEMO_INDOOR: Partial<Record<SportId, boolean>> = {
  tableTennis: true,
  badminton: true,
};

/**
 * 免登录演示样例：不请求账号或网络，使用本地解析与确定性规则生成一份完整草稿。
 * 它只用于展示「自然语言 → 条件 → 可修改方案」的完整链路，不会自动发布球局。
 */
export function createPlannerDemo(sport: SportId, now = new Date()): PlannerDemo {
  const text = DEMO_TEXT[sport];
  const parsed = parseIntentLocal(text, now, sport);
  const base: Draft = {
    ...createDefaultDraft(now),
    ...sportDefaults(sport),
    startsAt: toLocalInput(nextSlot(now, 19, 30)),
    maxCourts: sport === 'volleyball' ? 2 : 1,
  };
  const extra: Partial<Draft> = {
    sport,
    title: `${SPORTS[sport].label} · 一句话组局演示`,
    venue: DEMO_VENUE[sport] ?? '',
    indoor: DEMO_INDOOR[sport] ?? false,
    maxCourts: sport === 'volleyball' ? 2 : 1,
  };
  if (isRacketSport(sport)) {
    extra.skillMix = { newbie: 1, casual: 2, advanced: 1 };
  }
  if (sport === 'volleyball') {
    extra.positionPrefs = {
      receiver: 0,
      setter: 2,
      outside: 5,
      middle: 4,
      opposite: 2,
      libero: 2,
      flexible: 3,
    };
  }

  const patch = { ...parsed.patch, ...extra };
  const draft = normalizeDraft(mergeIntent(base, patch));
  const understood = [...parsed.understood];
  if (isRacketSport(sport) && draft.racketFormat === 'doubles' && !understood.some((item) => item.startsWith('打法'))) {
    understood.push('打法：双打');
  }
  if (understood.length === 0) {
    understood.push('已按示例填充组局条件');
  }
  const intent: IntentResult = {
    ...parsed,
    patch,
    understood,
    uncertainty: ['免登录演示：已自动填入示例需求，结果可逐项修改；发布球局仍需登录', ...parsed.uncertainty],
    source: 'local',
  };
  return { text, draft, intent };
}
