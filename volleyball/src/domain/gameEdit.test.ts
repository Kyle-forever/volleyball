import { describe, expect, it } from 'vitest';
import { normalizeMyPositions, validateGameEdit, validateMyPositions } from './gameEdit';

describe('球局时间地点修改校验', () => {
  const base = { startsAt: '2026-12-25T18:30', venue: '体育馆二楼', indoor: true, courtIds: ['west' as const] };

  it('接受有效的时间、地点和场地组合', () => {
    expect(validateGameEdit(base)).toBeNull();
    expect(validateGameEdit({ ...base, courtIds: ['west', 'middle', 'east'], venue: '' })).toBeNull();
  });

  it('拒绝空时间、非法时间、超长地点和非法场地', () => {
    expect(validateGameEdit({ ...base, startsAt: '' })).toBe('请选择有效的开始时间');
    expect(validateGameEdit({ ...base, startsAt: 'not-a-date' })).toBe('请选择有效的开始时间');
    expect(validateGameEdit({ ...base, venue: 'a'.repeat(81) })).toBe('地点最多填写 80 个字');
    expect(validateGameEdit({ ...base, courtIds: [] })).toBe('请选择 1-3 块不同的有效场地');
    expect(validateGameEdit({ ...base, courtIds: ['west', 'west'] })).toBe('请选择 1-3 块不同的有效场地');
    expect(validateGameEdit({ ...base, courtIds: ['north' as 'west'] })).toBe('请选择 1-3 块不同的有效场地');
  });

  it('排球以外项目必须填写具体地点', () => {
    expect(validateGameEdit({ ...base, venue: '' }, 'football')).toBe('请填写具体地点');
    expect(validateGameEdit({ ...base, venue: '东操场' }, 'football')).toBeNull();
  });
});

describe('报名球友的位置校验', () => {
  it('归一化时去重并过滤无效位置', () => {
    expect(normalizeMyPositions(['setter', 'outside', 'setter', 'flexible', 'invalid' as 'setter'])).toEqual([
      'setter',
      'outside',
    ]);
  });

  it('至少选 1 个、最多选 6 个且不能重复', () => {
    expect(validateMyPositions([])).toBe('请至少选择 1 个位置');
    expect(validateMyPositions(['setter'])).toBeNull();
    expect(validateMyPositions(['setter', 'setter'])).toBe('请选择不同的排球位置');
    expect(validateMyPositions(['receiver', 'outside', 'middle', 'setter', 'libero', 'opposite'])).toBeNull();
    expect(validateMyPositions(['flexible'])).toBe('包含无效的排球位置');
  });
});
