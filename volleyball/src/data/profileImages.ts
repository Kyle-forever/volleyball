import { profileImageLayout, validateProfileImageFile, type ProfileImageKind } from '../domain/image';
import { supabase } from './games';

export const PROFILE_IMAGE_BUCKET = 'profile-images';

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('无法读取图片，请换一张 JPG、PNG 或 WebP 图片'));
    };
    image.src = objectUrl;
  });
}

export interface PreparedProfileImage {
  blob: Blob;
  dataUrl: string;
}

/** 在浏览器本地压缩并居中裁剪，云端的 blob 上传到 Storage，演示模式使用 data URL。 */
export async function prepareProfileImage(file: File, kind: ProfileImageKind): Promise<PreparedProfileImage> {
  const issue = validateProfileImageFile(file);
  if (issue) throw new Error(issue);
  const image = await loadImage(file);
  try {
    const layout = profileImageLayout(image.naturalWidth || image.width, image.naturalHeight || image.height, kind);
    const canvas = document.createElement('canvas');
    canvas.width = layout.width;
    canvas.height = layout.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('当前浏览器不支持图片处理');
    context.drawImage(
      image,
      layout.sx,
      layout.sy,
      layout.sourceWidth,
      layout.sourceHeight,
      0,
      0,
      layout.width,
      layout.height,
    );
    const quality = kind === 'avatar' ? 0.86 : 0.82;
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('图片处理失败，请换一张图片试试'))),
        'image/jpeg',
        quality,
      );
    });
    return { blob, dataUrl: canvas.toDataURL('image/jpeg', quality) };
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

function uploadErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('bucket')) {
    return '图片上传失败：请先在 Supabase 执行 0009_profile_images.sql 创建 profile-images 存储桶';
  }
  return '图片上传失败：' + message;
}

export async function uploadProfileImage(user: { id: string }, kind: ProfileImageKind, blob: Blob): Promise<string> {
  if (!supabase) throw new Error('云端未配置');
  const path = `${user.id}/${kind}`;
  const { error } = await supabase.storage.from(PROFILE_IMAGE_BUCKET).upload(path, blob, {
    upsert: true,
    contentType: blob.type || 'image/jpeg',
    cacheControl: '3600',
  });
  if (error) throw new Error(uploadErrorMessage(error.message));
  const { data } = supabase.storage.from(PROFILE_IMAGE_BUCKET).getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}

export async function removeProfileImage(user: { id: string }, kind: ProfileImageKind): Promise<void> {
  if (!supabase) return;
  await supabase.storage.from(PROFILE_IMAGE_BUCKET).remove([`${user.id}/${kind}`]);
}
