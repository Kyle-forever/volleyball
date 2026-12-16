import { describe, expect, it } from 'vitest';
import {
  availabilitySummary,
  dateSlotKey,
  hasAvailability,
  normalizeAvailabilitySlots,
  parseAvailabilitySlot,
  slotKey,
  toggleAvailabilitySlot,
} from './availability';

describe('可接邀请时段', () => {
  it('只保留合法时段并排序去重', () => {
    expect(normalizeAvailabilitySlots(['6-evening', '0-morning', '6-evening', 'bad', 9, '2-afternoon'])).toEqual([
      '0-morning',
      '2-afternoon',
      '6-evening',
    ]);
    expect(parseAvailabilitySlot('7-morning')).toBeNull();
    expect(parseAvailabilitySlot(3)).toBeNull();
  });

  it('切换时段并格式化摘要', () => {
    const first = toggleAvailabilitySlot([], 2, 'evening');
    expect(first).toEqual(['2-evening']);
    expect(availabilitySummary(first)).toBe('周三晚上');
    expect(toggleAvailabilitySlot(first, 2, 'evening')).toEqual([]);
  });

  it('把时间映射到星期和时段', () => {
    const wednesdayEvening = new Date(2026, 11, 16, 19, 30);
    expect(dateSlotKey(wednesdayEvening)).toBe(slotKey(2, 'evening'));
    expect(hasAvailability(['2-evening'], wednesdayEvening)).toBe(true);
    expect(hasAvailability(['2-afternoon'], wednesdayEvening)).toBe(false);
    expect(dateSlotKey('not-a-date')).toBeNull();
  });
});
