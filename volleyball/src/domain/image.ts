export type ProfileImageKind = 'avatar' | 'cover';

export interface ProfileImageLayout {
  sx: number;
  sy: number;
  sourceWidth: number;
  sourceHeight: number;
  width: number;
  height: number;
}

export const PROFILE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const PROFILE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const SPECS: Record<ProfileImageKind, { maxWidth: number; maxHeight: number; aspect: number }> = {
  avatar: { maxWidth: 512, maxHeight: 512, aspect: 1 },
  cover: { maxWidth: 1600, maxHeight: 600, aspect: 8 / 3 },
};

export function validateProfileImageFile(file: { type: string; size: number } | null | undefined): string | null {
  if (!file) return '请选择一张图片';
  if (!PROFILE_IMAGE_TYPES.includes(file.type.toLowerCase())) {
    return '仅支持 JPG、PNG 或 WebP 图片';
  }
  if (file.size > PROFILE_IMAGE_MAX_BYTES) return '图片不能超过 10 MB';
  return null;
}

/** 居中裁剪成头像（1:1）或背景（8:3），并限制输出尺寸，减少上传体积。 */
export function profileImageLayout(width: number, height: number, kind: ProfileImageKind): ProfileImageLayout {
  if (!(width > 0) || !(height > 0)) {
    return { sx: 0, sy: 0, sourceWidth: 1, sourceHeight: 1, width: 1, height: 1 };
  }
  const spec = SPECS[kind];
  let sourceWidth = width;
  let sourceHeight = height;
  if (width / height > spec.aspect) {
    sourceWidth = height * spec.aspect;
  } else {
    sourceHeight = width / spec.aspect;
  }
  const scale = Math.min(1, spec.maxWidth / sourceWidth, spec.maxHeight / sourceHeight);
  return {
    sx: (width - sourceWidth) / 2,
    sy: (height - sourceHeight) / 2,
    sourceWidth,
    sourceHeight,
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}
