import type { PoseFrame, PosePoint } from '../domain/pose';

export interface PoseAnalysisProgress {
  phase: 'model' | 'video' | 'frames' | 'review';
  percent: number;
  message: string;
}

export interface PoseAnalysisOutput {
  frames: PoseFrame[];
  truncated: boolean;
  analyzedDurationSec: number;
}

interface AnalyzeOptions {
  file: File;
  onProgress?: (progress: PoseAnalysisProgress) => void;
  signal?: AbortSignal;
}

const SAMPLE_FPS = 10;
const MAX_DURATION_SEC = 15;
const MAX_FILE_BYTES = 300 * 1024 * 1024;

function assetBase(): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.endsWith('/') ? base : `${base}/`;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('分析已取消', 'AbortError');
  }
}

function toPosePoints(
  points: Array<{ x: number; y: number; z: number; visibility?: number }> | undefined,
): PosePoint[] {
  if (!points) return [];
  return points.map((point) => ({
    x: point.x,
    y: point.y,
    z: point.z,
    visibility: point.visibility ?? 0,
  }));
}

function waitForLoadedVideo(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('无法读取这个视频，请换一个 MP4 或 WebM 文件'));
    };
    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('error', onError);
  });
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - time) < 0.001 && video.readyState >= 2) {
      resolve();
      return;
    }
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      window.clearTimeout(timer);
    };
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('视频定位失败，请换一个文件重试'));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('视频定位超时，请换一个较短或较小的文件'));
    }, 8000);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = time;
  });
}

async function resolveDuration(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  video.currentTime = Number.MAX_SAFE_INTEGER;
  await new Promise<void>((resolve) => {
    const finish = () => {
      video.removeEventListener('durationchange', finish);
      video.removeEventListener('seeked', finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 1800);
    video.addEventListener('durationchange', finish);
    video.addEventListener('seeked', finish);
  });
  video.currentTime = 0;
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  throw new Error('无法读取视频时长，请转换成 MP4 后再试');
}

/**
 * 在浏览器本地抽帧并做姿态识别。视频只作为 <video> 的 Object URL 使用，不会上传。
 * 返回的每一帧同时带归一化坐标（画骨架）和世界坐标（算角度）。
 */
export async function analyzePoseVideo({ file, onProgress, signal }: AnalyzeOptions): Promise<PoseAnalysisOutput> {
  if (file.type && !file.type.startsWith('video/')) {
    throw new Error('请选择视频文件');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('视频文件过大，建议上传 300MB 以内的短视频');
  }
  throwIfAborted(signal);

  const report = (phase: PoseAnalysisProgress['phase'], percent: number, message: string) =>
    onProgress?.({ phase, percent, message });

  let video: HTMLVideoElement | null = null;
  let objectUrl = '';
  let landmarker: {
    detectForVideo: (frame: HTMLVideoElement, timestamp: number) => unknown;
    close: () => void;
  } | null = null;

  try {
    report('video', 4, '正在读取视频…');
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    objectUrl = URL.createObjectURL(file);
    video.src = objectUrl;
    video.load();
    await waitForLoadedVideo(video);
    throwIfAborted(signal);
    const duration = await resolveDuration(video);
    throwIfAborted(signal);

    report('model', 10, '正在加载本地姿态模型…');
    let landmarkerModule: typeof import('@mediapipe/tasks-vision');
    try {
      landmarkerModule = await import('@mediapipe/tasks-vision');
    } catch {
      throw new Error('当前浏览器无法加载姿态模型，请使用新版 Chrome、Edge 或 Safari');
    }
    throwIfAborted(signal);

    const assetRoot = `${assetBase()}models/pose`;
    const wasmFileset = await landmarkerModule.FilesetResolver.forVisionTasks(assetRoot);
    throwIfAborted(signal);
    try {
      landmarker = await landmarkerModule.PoseLandmarker.createFromOptions(wasmFileset, {
        baseOptions: {
          modelAssetPath: `${assetRoot}/pose_landmarker_lite.task`,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    } catch {
      throw new Error('姿态模型加载失败，请刷新页面或换用新版 Chrome / Edge 后重试');
    }
    throwIfAborted(signal);

    const endSec = Math.min(duration, MAX_DURATION_SEC);
    const lastTime = Math.max(0, endSec - 0.04);
    const frameCount = Math.max(1, Math.floor(lastTime * SAMPLE_FPS) + 1);
    const aspect = video.videoWidth > 0 && video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 1;
    const frames: PoseFrame[] = [];
    let lastDetectTimestamp = -1;

    for (let index = 0; index < frameCount; index += 1) {
      throwIfAborted(signal);
      const sampleTime = Math.min(lastTime, index / SAMPLE_FPS);
      await seekVideo(video, sampleTime);
      throwIfAborted(signal);

      const detectTimestamp = Math.max(lastDetectTimestamp + 1, Math.round(sampleTime * 1000));
      lastDetectTimestamp = detectTimestamp;
      const rawResult = landmarker.detectForVideo(video, detectTimestamp) as {
        landmarks?: Array<Array<{ x: number; y: number; z: number; visibility?: number }>>;
        worldLandmarks?: Array<Array<{ x: number; y: number; z: number; visibility?: number }>>;
      };
      const landmarks = toPosePoints(rawResult.landmarks?.[0]);
      const world = toPosePoints(rawResult.worldLandmarks?.[0]);
      frames.push({
        timeMs: Math.round(sampleTime * 1000),
        landmarks,
        world: world.length === landmarks.length && world.length > 0 ? world : undefined,
        aspect,
      });

      const percent = 15 + Math.round(((index + 1) / frameCount) * 75);
      report('frames', percent, `正在逐帧识别姿态 ${index + 1}/${frameCount}`);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }

    report('review', 96, '正在整理姿势提示…');
    return {
      frames,
      truncated: duration > MAX_DURATION_SEC + 0.01,
      analyzedDurationSec: endSec,
    };
  } finally {
    landmarker?.close();
    video?.pause();
    if (video) {
      video.removeAttribute('src');
      video.load();
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
