export interface PosePoint {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface PoseFrame {
  timeMs: number;
  /** 归一化图像坐标，y 向下，用于骨架示意和画面内的重心变化。 */
  landmarks: PosePoint[];
  /** 世界坐标（米），用于关节角度和相对距离；缺失时回退到 landmarks。 */
  world?: PosePoint[];
  /** videoWidth / videoHeight，用于消除归一化坐标的横纵比例差异。 */
  aspect?: number;
}

/** MediaPipe Pose 的 33 个关键点索引。 */
export const POSE = {
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

export const CORE_LANDMARKS = [
  POSE.leftShoulder,
  POSE.rightShoulder,
  POSE.leftElbow,
  POSE.rightElbow,
  POSE.leftWrist,
  POSE.rightWrist,
  POSE.leftHip,
  POSE.rightHip,
] as const;

export const LEG_LANDMARKS = [POSE.leftKnee, POSE.rightKnee, POSE.leftAnkle, POSE.rightAnkle] as const;

const MIN_VISIBILITY = 0.45;

export interface Point2 {
  x: number;
  y: number;
  z: number;
}

export function visible(points: PosePoint[], index: number, minVisibility = MIN_VISIBILITY): boolean {
  const point = points[index];
  return Boolean(point && point.visibility >= minVisibility);
}

export function allVisible(points: PosePoint[], indices: readonly number[], minVisibility = MIN_VISIBILITY): boolean {
  return indices.every((index) => visible(points, index, minVisibility));
}

export function averageVisibility(points: PosePoint[], indices: readonly number[]): number {
  if (indices.length === 0) return 0;
  let total = 0;
  let count = 0;
  for (const index of indices) {
    const point = points[index];
    if (!point) continue;
    total += point.visibility;
    count += 1;
  }
  return count === 0 ? 0 : total / count;
}

/** 判断一帧是否包含足以分析的基础上半身关键点。 */
export function isUsableFrame(frame: PoseFrame): boolean {
  const points = frame.landmarks;
  if (!Array.isArray(points) || points.length < 29) return false;
  return allVisible(points, CORE_LANDMARKS) && averageVisibility(points, CORE_LANDMARKS) >= 0.5;
}

export function frameHasLegs(frame: PoseFrame): boolean {
  return allVisible(frame.landmarks, LEG_LANDMARKS, 0.4);
}

/** 关节角度和比例使用世界坐标；没有世界坐标时退回归一化坐标。 */
export function geometryPoints(frame: PoseFrame): PosePoint[] {
  return frame.world && frame.world.length >= 33 ? frame.world : frame.landmarks;
}

export function midpoint(a: PosePoint, b: PosePoint): Point2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
}

export function distance(a: Point2, b: Point2): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function screenDistance2D(a: Point2, b: Point2, aspect: number): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

export function angleDegrees(a: PosePoint, b: PosePoint, c: PosePoint): number | null {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const uz = a.z - b.z;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const vz = c.z - b.z;
  const un = Math.hypot(ux, uy, uz);
  const vn = Math.hypot(vx, vy, vz);
  if (un === 0 || vn === 0) return null;
  const cosine = (ux * vx + uy * vy + uz * vz) / (un * vn);
  return (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
}

export function angleFromHorizontal(a: PosePoint, b: PosePoint): number | null {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  if (dx === 0 && dy === 0) return null;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

export function hipMidY(frame: PoseFrame): number | null {
  const points = frame.landmarks;
  const left = points[POSE.leftHip];
  const right = points[POSE.rightHip];
  if (!left || !right) return null;
  return (left.y + right.y) / 2;
}

export function hipMidX(frame: PoseFrame): number | null {
  const points = frame.landmarks;
  const left = points[POSE.leftHip];
  const right = points[POSE.rightHip];
  if (!left || !right) return null;
  return (left.x + right.x) / 2;
}

/**
 * 侧面拍摄时双肩在画面里会明显重叠，正面拍摄时双肩更宽。
 * 用双肩画面宽度 / 躯干画面长度估计机位，避免把正面左右晃动误判成前倾。
 */
export function viewRatio(frame: PoseFrame): number | null {
  const points = frame.landmarks;
  const leftShoulder = points[POSE.leftShoulder];
  const rightShoulder = points[POSE.rightShoulder];
  const leftHip = points[POSE.leftHip];
  const rightHip = points[POSE.rightHip];
  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) return null;
  const aspect = frame.aspect && frame.aspect > 0 ? frame.aspect : 1;
  const shoulderWidth = screenDistance2D(leftShoulder, rightShoulder, aspect);
  const shoulderMid = midpoint(leftShoulder, rightShoulder);
  const hipMid = midpoint(leftHip, rightHip);
  const torso = screenDistance2D(shoulderMid, hipMid, aspect);
  if (torso === 0) return null;
  return shoulderWidth / torso;
}

export type CameraView = 'side' | 'front' | 'angled' | 'unknown';

export function viewFromRatio(ratio: number | null): CameraView {
  if (ratio === null) return 'unknown';
  if (ratio < 0.55) return 'side';
  if (ratio > 0.75) return 'front';
  return 'angled';
}
