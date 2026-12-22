import { SUPABASE_URL, SUPABASE_KEY } from '../data/config';
import { supabase } from '../data/games';
export interface Report {
  valid: boolean;
  score: number | null;
  summary: string;
  advice: string;
  start?: number;
  end?: number;
  frames: string[];
}
function wait(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const clean = () => {
      clearTimeout(timer);
      video.removeEventListener(event, success);
      video.removeEventListener('error', failed);
      signal.removeEventListener('abort', failed);
    };
    const success = () => {
      clean();
      resolve();
    };
    const failed = () => {
      clean();
      reject(new Error('视频读取失败，请使用较短的 H.264 MP4 视频'));
    };
    const timer = setTimeout(failed, 10000);
    video.addEventListener(event, success);
    video.addEventListener('error', failed);
    signal.addEventListener('abort', failed);
    if (signal.aborted) failed();
  });
}
async function sample(file: File, signal: AbortSignal, progress: (n: number) => void) {
  if (file.size > 300 * 1024 * 1024) throw Error('请选择 300 MB 以内的视频');
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(file);
  try {
    const ready = wait(video, 'loadeddata', signal);
    video.src = url;
    video.load();
    await ready;
    if (!Number.isFinite(video.duration)) {
      const seek = wait(video, 'seeked', signal);
      video.currentTime = 1e9;
      await seek;
    }
    if (!Number.isFinite(video.duration) || video.duration < 1 || video.duration > 15.1)
      throw Error('请将视频剪到 1–15 秒，尽量只保留一次完整垫球。');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx || !canvas.width || !canvas.height) throw Error('当前浏览器无法读取视频画面');
    const frames: string[] = [];
    for (let i = 0; i < 12; i++) {
      const seek = wait(video, 'seeked', signal);
      video.currentTime = (video.duration * (i + 0.5)) / 12;
      await seek;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.76));
      progress(i + 1);
    }
    return frames;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
export async function reviewCloud(file: File, signal: AbortSignal, progress: (n: number) => void): Promise<Report> {
  if (!supabase) throw Error('未连接 Supabase');
  const session = (await supabase.auth.getSession()).data.session;
  if (!session) throw Error('请先登录野球局');
  const frames = await sample(file, signal, progress);
  signal.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel);
  const timer = setTimeout(cancel, 70000);
  try {
    const res = await fetch(SUPABASE_URL + '/functions/v1/analyze-bump', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_KEY,
        Authorization: 'Bearer ' + session.access_token,
      },
      body: JSON.stringify({ frames }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok)
      throw Error(
        res.status === 404 ? '请先部署 analyze-bump 云函数' : data?.error || '云端请求失败（' + res.status + '）',
      );
    if (
      typeof data?.valid !== 'boolean' ||
      typeof data.summary !== 'string' ||
      typeof data.advice !== 'string' ||
      (data.valid &&
        (!Number.isInteger(data.score) ||
          data.score < 0 ||
          data.score > 100 ||
          !Number.isInteger(data.start) ||
          !Number.isInteger(data.end) ||
          data.start < 1 ||
          data.end > 12 ||
          data.start >= data.end))
    )
      throw Error('云端报告格式异常，请检查函数版本');
    return { ...data, score: data.valid ? data.score : null, frames };
  } catch (e) {
    if (controller.signal.aborted) throw new Error('云端分析超时，请重试', { cause: e });
    throw e;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
