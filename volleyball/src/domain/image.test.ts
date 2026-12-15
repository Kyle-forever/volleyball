import { describe, expect, it } from 'vitest';
import { profileImageLayout, validateProfileImageFile } from './image';

describe('个人图片处理', () => {
  it('头像居中裁剪为方形并缩放到 512 以内', () => {
    const layout = profileImageLayout(2000, 1000, 'avatar');
    expect(layout).toMatchObject({ sx: 500, sy: 0, sourceWidth: 1000, sourceHeight: 1000, width: 512, height: 512 });
  });

  it('背景图按 8:3 比例裁剪并限制最大 1600×600', () => {
    const layout = profileImageLayout(800, 800, 'cover');
    expect(layout.height).toBe(300);
    expect(layout.width).toBe(800);
    expect(layout.sy).toBe(250);
    const big = profileImageLayout(4000, 2000, 'cover');
    expect(big.width).toBeLessThanOrEqual(1600);
    expect(big.height).toBeLessThanOrEqual(600);
  });

  it('只接受常见图片格式和 10MB 以内的文件', () => {
    expect(validateProfileImageFile({ type: 'image/jpeg', size: 1024 })).toBeNull();
    expect(validateProfileImageFile({ type: 'image/gif', size: 1024 })).toContain('仅支持');
    expect(validateProfileImageFile({ type: 'image/png', size: 11 * 1024 * 1024 })).toContain('10 MB');
    expect(validateProfileImageFile(null)).toContain('请选择');
  });
});
