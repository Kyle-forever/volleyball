import { describe, expect, it } from 'vitest';
import { friendlyJoinError } from './errors';

describe('报名错误文案', () => {
  it('容量已满 → 球局已满', () => {
    expect(friendlyJoinError('球局已满')).toBe('球局已满');
  });

  it('球局不存在或已关闭 → 刷新后再试', () => {
    expect(friendlyJoinError('球局不存在或已关闭')).toBe('这个球局已关闭或不存在，刷新后再试');
  });

  it('未登录 → 提示先登录', () => {
    expect(friendlyJoinError('请先登录再报名')).toBe('请先登录再报名');
  });

  it('其他数据库错误原样透出，方便排查', () => {
    expect(friendlyJoinError('connection refused')).toBe('connection refused');
  });
});
