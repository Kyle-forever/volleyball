export const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'] as const;
export const PERIODS = ['morning', 'afternoon', 'evening'] as const;

export type AvailabilityPeriod = (typeof PERIODS)[number];
export type AvailabilitySlot = `${number}-${AvailabilityPeriod}`;

export const PERIOD_LABELS: Record<AvailabilityPeriod, string> = {
  morning: '上午',
  afternoon: '下午',
  evening: '晚上',
};

const WEEKDAY_SET = new Set<number>(WEEKDAY_LABELS.map((_, index) => index));
const PERIOD_SET = new Set<string>(PERIODS);

export function slotKey(day: number, period: AvailabilityPeriod): AvailabilitySlot {
  return `${day}-${period}`;
}

export function parseAvailabilitySlot(value: unknown): { day: number; period: AvailabilityPeriod } | null {
  if (typeof value !== 'string') return null;
  const match = /^([0-6])-(morning|afternoon|evening)$/.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const period = match[2] as AvailabilityPeriod;
  if (!WEEKDAY_SET.has(day) || !PERIOD_SET.has(period)) return null;
  return { day, period };
}

/** 归一化本地资料/数据库中的可用时段，去掉重复与非法值，按星期和时段排序。 */
export function normalizeAvailabilitySlots(input: unknown): AvailabilitySlot[] {
  if (!Array.isArray(input)) return [];
  const slots = new Set<AvailabilitySlot>();
  for (const item of input) {
    const parsed = parseAvailabilitySlot(item);
    if (parsed) slots.add(slotKey(parsed.day, parsed.period));
  }
  const periodOrder = new Map(PERIODS.map((period, index) => [period, index]));
  return Array.from(slots).sort((a, b) => {
    const left = parseAvailabilitySlot(a)!;
    const right = parseAvailabilitySlot(b)!;
    return left.day - right.day || periodOrder.get(left.period)! - periodOrder.get(right.period)!;
  });
}

export function toggleAvailabilitySlot(
  current: AvailabilitySlot[],
  day: number,
  period: AvailabilityPeriod,
): AvailabilitySlot[] {
  const key = slotKey(day, period);
  return normalizeAvailabilitySlots(current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
}

/** JS Date.getDay() 的周日=0，转换为周一起始的 0–6。 */
export function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function periodFromHour(hour: number): AvailabilityPeriod {
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

/** 取时间对应的星期与时段；无效日期返回 null。 */
export function dateSlotKey(value: string | Date): AvailabilitySlot | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return slotKey(weekdayIndex(date), periodFromHour(date.getHours()));
}

export function hasAvailability(slots: AvailabilitySlot[], startsAt: string | Date): boolean {
  const key = dateSlotKey(startsAt);
  if (!key) return false;
  return normalizeAvailabilitySlots(slots).includes(key);
}

export function formatAvailabilitySlot(slot: AvailabilitySlot): string {
  const parsed = parseAvailabilitySlot(slot);
  if (!parsed) return slot;
  return `${WEEKDAY_LABELS[parsed.day]}${PERIOD_LABELS[parsed.period]}`;
}

export function availabilitySummary(slots: AvailabilitySlot[]): string {
  const normalized = normalizeAvailabilitySlots(slots);
  if (normalized.length === 0) return '未设置可接邀请时段';
  return normalized.map(formatAvailabilitySlot).join('、');
}
