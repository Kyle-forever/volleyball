import {
  POSE,
  angleDegrees,
  angleFromHorizontal,
  distance,
  frameHasLegs,
  geometryPoints,
  hipMidY,
  isUsableFrame,
  midpoint,
  viewFromRatio,
  viewRatio,
  visible,
  type CameraView,
  type PoseFrame,
  type PosePoint,
} from './pose';

export type FindingStatus = 'good' | 'adjust' | 'risk' | 'info';

export interface ReviewFinding {
  id: string;
  title: string;
  status: FindingStatus;
  detail: string;
  suggestion?: string;
  /** 建议项只作提示，不参与参考分计算。 */
  advisory?: boolean;
  weight?: number;
}

export interface CaptureQuality {
  totalFrames: number;
  validFrames: number;
  validRatio: number;
  durationMs: number;
  view: CameraView;
  legsVisible: boolean;
  issues: string[];
}

export interface Keyframes {
  prep: PoseFrame | null;
  platform: PoseFrame | null;
  finish: PoseFrame | null;
}

export interface BumpReviewResult {
  canReview: boolean;
  summary: string;
  score: number | null;
  quality: CaptureQuality;
  keyframes: Keyframes;
  findings: ReviewFinding[];
  notes: string[];
}

/**
 * 第一版阈值是经验初值，后续需要用标准运动员/教练视频校准。
 * 角度按 0–180° 计算；“接近 180°”表示关节伸直。
 */
const LIMITS = {
  elbowGood: 160,
  elbowAdjust: 145,
  wristGood: 0.3,
  wristAdjust: 0.5,
  forearmGood: 20,
  forearmAdjust: 35,
  kneeGood: 145,
  kneeAdjust: 160,
  hipRiseGood: 0.015,
  hipRiseAdjust: 0.005,
  kneeExtendGood: 5,
  torsoLeanGoodMin: 5,
  torsoLeanGoodMax: 35,
  torsoLeanRisk: 45,
  shoulderRaiseThreshold: 0.42,
} as const;

const LIMIT_VISIBILITY = 0.4;

const REVIEW_NOTES = [
  '本结果只依据画面中的身体关键点，适合做姿势参考，不等于专业教练判定。',
  '视频在浏览器本地分析；画面里没有排球，无法判断击球时机、精确触球点和落点。',
  '压腕、触球部位和肩部提肩等细节受拍摄角度影响较大，部分只作建议。',
];

function mean(values: Array<number | null>): number | null {
  const list = values.filter((value): value is number => value !== null && Number.isFinite(value));
  return list.length === 0 ? null : list.reduce((total, value) => total + value, 0) / list.length;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function geometryPoint(frame: PoseFrame, index: number): PosePoint | null {
  const points = geometryPoints(frame);
  return visible(points, index, LIMIT_VISIBILITY) ? points[index] : null;
}

function jointAngle(frame: PoseFrame, a: number, b: number, c: number): number | null {
  const pa = geometryPoint(frame, a);
  const pb = geometryPoint(frame, b);
  const pc = geometryPoint(frame, c);
  return pa && pb && pc ? angleDegrees(pa, pb, pc) : null;
}

function elbowsAngle(frame: PoseFrame): number | null {
  return mean([
    jointAngle(frame, POSE.leftShoulder, POSE.leftElbow, POSE.leftWrist),
    jointAngle(frame, POSE.rightShoulder, POSE.rightElbow, POSE.rightWrist),
  ]);
}

function kneesAngle(frame: PoseFrame): number | null {
  return mean([
    jointAngle(frame, POSE.leftHip, POSE.leftKnee, POSE.leftAnkle),
    jointAngle(frame, POSE.rightHip, POSE.rightKnee, POSE.rightAnkle),
  ]);
}

function wristGapRatio(frame: PoseFrame): number | null {
  const leftWrist = geometryPoint(frame, POSE.leftWrist);
  const rightWrist = geometryPoint(frame, POSE.rightWrist);
  const leftShoulder = geometryPoint(frame, POSE.leftShoulder);
  const rightShoulder = geometryPoint(frame, POSE.rightShoulder);
  if (!leftWrist || !rightWrist || !leftShoulder || !rightShoulder) return null;
  const shoulderWidth = distance(leftShoulder, rightShoulder);
  if (shoulderWidth === 0) return null;
  return distance(leftWrist, rightWrist) / shoulderWidth;
}

function forearmsAngle(frame: PoseFrame): number | null {
  const angles = [[POSE.leftElbow, POSE.leftWrist] as const, [POSE.rightElbow, POSE.rightWrist] as const].map(
    ([elbow, wrist]) => {
      const a = geometryPoint(frame, elbow);
      const b = geometryPoint(frame, wrist);
      return a && b ? angleFromHorizontal(a, b) : null;
    },
  );
  return mean(angles);
}

function torsoLeanAngle(frame: PoseFrame): number | null {
  const leftShoulder = geometryPoint(frame, POSE.leftShoulder);
  const rightShoulder = geometryPoint(frame, POSE.rightShoulder);
  const leftHip = geometryPoint(frame, POSE.leftHip);
  const rightHip = geometryPoint(frame, POSE.rightHip);
  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) return null;
  const shoulders = midpoint(leftShoulder, rightShoulder);
  const hips = midpoint(leftHip, rightHip);
  const up = hips.y - shoulders.y;
  const forward = Math.abs(shoulders.x - hips.x);
  if (up <= 0) return 90;
  return (Math.atan2(forward, up) * 180) / Math.PI;
}

function earShoulderGapRatio(frame: PoseFrame): number | null {
  const points = geometryPoints(frame);
  const indices = [POSE.leftEar, POSE.rightEar, POSE.leftShoulder, POSE.rightShoulder, POSE.leftHip, POSE.rightHip];
  if (!indices.every((index) => visible(points, index, LIMIT_VISIBILITY))) return null;
  const earMid = midpoint(points[POSE.leftEar], points[POSE.rightEar]);
  const shoulderMid = midpoint(points[POSE.leftShoulder], points[POSE.rightShoulder]);
  const hipMid = midpoint(points[POSE.leftHip], points[POSE.rightHip]);
  const torso = distance(shoulderMid, hipMid);
  if (torso === 0) return null;
  return Math.max(0, shoulderMid.y - earMid.y) / torso;
}

function platformScore(frame: PoseFrame): number {
  const elbow = elbowsAngle(frame);
  const gap = wristGapRatio(frame);
  const forearm = forearmsAngle(frame);
  const scores: number[] = [];
  if (elbow !== null) scores.push(clamp(elbow / 180, 0, 1));
  if (gap !== null) scores.push(1 - clamp(gap / 0.8, 0, 1));
  if (forearm !== null) scores.push(1 - clamp(forearm / 60, 0, 1));
  return scores.length === 0 ? 0 : scores.reduce((total, value) => total + value, 0) / scores.length;
}

function rounded(value: number): number {
  return Math.round(value);
}

export function reviewBump(frames: PoseFrame[]): BumpReviewResult {
  const totalFrames = frames.length;
  const usableEntries = frames.map((frame, index) => ({ frame, index })).filter(({ frame }) => isUsableFrame(frame));
  const validFrames = usableEntries.length;
  const validRatio = totalFrames === 0 ? 0 : validFrames / totalFrames;
  const times = frames.map((frame) => frame.timeMs);
  const durationMs = times.length > 1 ? Math.max(...times) - Math.min(...times) : 0;
  const ratios = usableEntries.map(({ frame }) => viewRatio(frame)).filter((ratio): ratio is number => ratio !== null);
  const view = viewFromRatio(median(ratios));
  const legsVisible =
    validFrames > 0 && usableEntries.filter(({ frame }) => frameHasLegs(frame)).length / validFrames >= 0.6;

  const issues: string[] = [];
  if (totalFrames === 0) {
    issues.push('没有读取到可分析的视频帧。');
  } else {
    if (validFrames < 4) issues.push(`只识别到 ${validFrames} 帧完整姿态，建议重拍。`);
    if (validRatio < 0.4) issues.push(`只有 ${rounded(validRatio * 100)}% 的帧识别到完整姿态。`);
    if (durationMs < 800) issues.push('视频较短，建议拍摄 5–15 秒的垫球动作。');
  }
  if (validFrames > 0 && !legsVisible) issues.push('腿部未完整入镜，无法评估屈膝和蹬地。');
  if (view === 'front' || view === 'angled' || view === 'unknown') {
    issues.push('建议从侧面拍摄；正面或斜侧画面会降低前倾判断的可靠性。');
  }

  const quality: CaptureQuality = {
    totalFrames,
    validFrames,
    validRatio,
    durationMs,
    view,
    legsVisible,
    issues,
  };
  const emptyKeyframes: Keyframes = { prep: null, platform: null, finish: null };

  if (totalFrames === 0 || validFrames < 4 || validRatio < 0.4 || durationMs < 800) {
    return {
      canReview: false,
      summary: '有效姿态不足，暂时无法给出可靠建议。请拍摄 5–15 秒、人物全身入镜、光线充足、镜头固定的视频再试。',
      score: null,
      quality,
      keyframes: emptyKeyframes,
      findings: [],
      notes: REVIEW_NOTES,
    };
  }

  const prepPool = usableEntries.slice(0, Math.max(1, Math.ceil(usableEntries.length * 0.7)));
  let prepEntry = prepPool[0];
  let deepestHip = hipMidY(prepEntry.frame) ?? Number.NEGATIVE_INFINITY;
  for (const entry of prepPool) {
    const hip = hipMidY(entry.frame);
    if (hip !== null && hip > deepestHip) {
      deepestHip = hip;
      prepEntry = entry;
    }
  }

  const afterPrep = usableEntries.filter((entry) => entry.index >= prepEntry.index);
  let platformEntry = afterPrep[0] ?? prepEntry;
  let bestPlatformScore = Number.NEGATIVE_INFINITY;
  for (const entry of afterPrep) {
    const score = platformScore(entry.frame);
    if (score > bestPlatformScore) {
      bestPlatformScore = score;
      platformEntry = entry;
    }
  }
  const finishEntry = usableEntries[usableEntries.length - 1];
  const prep = prepEntry.frame;
  const platform = platformEntry.frame;
  const finish = finishEntry.frame;
  const keyframes: Keyframes = { prep, platform, finish };

  const findings: ReviewFinding[] = [];

  if (!legsVisible) {
    findings.push({
      id: 'knee',
      title: '屈膝准备',
      status: 'info',
      detail: '腿部关键点未完整入镜，无法判断屈膝幅度。',
      suggestion: '拍摄时让膝盖和脚踝都进入画面。',
    });
  } else {
    const knee = kneesAngle(prep);
    if (knee === null) {
      findings.push({
        id: 'knee',
        title: '屈膝准备',
        status: 'info',
        detail: '准备帧的腿部关键点不够清晰，无法判断屈膝幅度。',
      });
    } else if (knee <= LIMITS.kneeGood) {
      findings.push({
        id: 'knee',
        title: '屈膝准备',
        status: 'good',
        detail: `准备时膝关节约 ${rounded(knee)}°，屈膝比较充分。`,
        weight: 15,
      });
    } else if (knee <= LIMITS.kneeAdjust) {
      findings.push({
        id: 'knee',
        title: '屈膝准备',
        status: 'adjust',
        detail: `准备时膝关节约 ${rounded(knee)}°，还可以再屈膝一些。`,
        suggestion: '两脚开立，屈髋屈膝把重心降下来，不要直着腿等球。',
        weight: 15,
      });
    } else {
      findings.push({
        id: 'knee',
        title: '屈膝准备',
        status: 'risk',
        detail: `准备时膝关节接近伸直（约 ${rounded(knee)}°）。`,
        suggestion: '先屈膝、降重心，再移动取位和垫球。',
        weight: 15,
      });
    }
  }

  const elbow = elbowsAngle(platform);
  if (elbow === null) {
    findings.push({
      id: 'elbow',
      title: '肘关节伸直',
      status: 'info',
      detail: '手臂关键点不够清晰，无法判断肘关节伸展。',
    });
  } else if (elbow >= LIMITS.elbowGood) {
    findings.push({
      id: 'elbow',
      title: '肘关节伸直',
      status: 'good',
      detail: `平台帧两肘平均约 ${rounded(elbow)}°，接近伸直。`,
      weight: 20,
    });
  } else if (elbow >= LIMITS.elbowAdjust) {
    findings.push({
      id: 'elbow',
      title: '肘关节伸直',
      status: 'adjust',
      detail: `平台帧两肘平均约 ${rounded(elbow)}°，还可以再伸直一些。`,
      suggestion: '双肘向内夹紧，触球时不要让肘关节弯下去。',
      weight: 20,
    });
  } else {
    findings.push({
      id: 'elbow',
      title: '肘关节伸直',
      status: 'risk',
      detail: `平台帧两肘平均约 ${rounded(elbow)}°，弯曲比较明显。`,
      suggestion: '先把双臂伸直夹紧，手肘不要弯，用前臂平面接触球。',
      weight: 20,
    });
  }

  const wristGap = wristGapRatio(platform);
  if (wristGap === null) {
    findings.push({
      id: 'wrist-gap',
      title: '双腕并拢',
      status: 'info',
      detail: '手腕或肩部关键点不够清晰，无法判断双腕间距。',
    });
  } else if (wristGap <= LIMITS.wristGood) {
    findings.push({
      id: 'wrist-gap',
      title: '双腕并拢',
      status: 'good',
      detail: `两腕间距约为肩宽的 ${rounded(wristGap * 100)}%，平台比较紧凑。`,
      weight: 20,
    });
  } else if (wristGap <= LIMITS.wristAdjust) {
    findings.push({
      id: 'wrist-gap',
      title: '双腕并拢',
      status: 'adjust',
      detail: `两腕间距约为肩宽的 ${rounded(wristGap * 100)}%，还可以更靠近。`,
      suggestion: '两手并拢，拇指对齐相叠，让手腕靠紧形成稳定击球面。',
      weight: 20,
    });
  } else {
    findings.push({
      id: 'wrist-gap',
      title: '双腕并拢',
      status: 'risk',
      detail: `两腕间距约为肩宽的 ${rounded(wristGap * 100)}%，平台比较散。`,
      suggestion: '双手先靠拢再夹紧，不要让两只手分开。',
      weight: 20,
    });
  }

  const forearm = forearmsAngle(platform);
  if (forearm === null) {
    findings.push({
      id: 'forearm',
      title: '前臂平台端平',
      status: 'info',
      detail: '前臂关键点不够清晰，无法判断平台角度。',
    });
  } else if (forearm <= LIMITS.forearmGood) {
    findings.push({
      id: 'forearm',
      title: '前臂平台端平',
      status: 'good',
      detail: `前臂与水平面约 ${rounded(forearm)}°，平台比较平。`,
      weight: 15,
    });
  } else if (forearm <= LIMITS.forearmAdjust) {
    findings.push({
      id: 'forearm',
      title: '前臂平台端平',
      status: 'adjust',
      detail: `前臂与水平面约 ${rounded(forearm)}°，略微上翘或下掉。`,
      suggestion: '大臂带前臂端平，手腕微压，让击球面尽量保持水平。',
      weight: 15,
    });
  } else {
    findings.push({
      id: 'forearm',
      title: '前臂平台端平',
      status: 'risk',
      detail: `前臂与水平面约 ${rounded(forearm)}°，平台倾斜比较明显。`,
      suggestion: '先把前臂端平再触球，避免手臂向上挑或向下掉。',
      weight: 15,
    });
  }

  if (!legsVisible) {
    findings.push({
      id: 'leg-drive',
      title: '蹬地送髋',
      status: 'info',
      detail: '腿部未完整入镜，无法判断蹬地与重心上升。',
    });
  } else {
    const prepHip = hipMidY(prep);
    const afterPrepLegs = afterPrep.filter(({ frame }) => frameHasLegs(frame));
    let highestHip = prepHip;
    for (const { frame } of afterPrepLegs) {
      const hip = hipMidY(frame);
      if (hip !== null && hip < (highestHip ?? Number.POSITIVE_INFINITY)) highestHip = hip;
    }
    const prepKnee = kneesAngle(prep);
    const kneeAfter = afterPrepLegs
      .map(({ frame }) => kneesAngle(frame))
      .filter((value): value is number => value !== null);
    const rise = prepHip !== null && highestHip !== null ? prepHip - highestHip : null;
    const kneeDelta = prepKnee !== null && kneeAfter.length > 0 ? Math.max(...kneeAfter) - prepKnee : null;
    if (rise === null || kneeDelta === null) {
      findings.push({
        id: 'leg-drive',
        title: '蹬地送髋',
        status: 'info',
        detail: '腿部关键点不足，无法判断蹬地和膝关节伸展。',
      });
    } else if (rise >= LIMITS.hipRiseGood && kneeDelta >= LIMITS.kneeExtendGood) {
      findings.push({
        id: 'leg-drive',
        title: '蹬地送髋',
        status: 'good',
        detail: `从准备到动作最高点，重心上升约 ${(rise * 100).toFixed(1)}% 画面高度，膝关节伸展约 ${rounded(kneeDelta)}°。`,
        weight: 15,
      });
    } else if (rise >= LIMITS.hipRiseAdjust || kneeDelta >= LIMITS.kneeExtendGood) {
      findings.push({
        id: 'leg-drive',
        title: '蹬地送髋',
        status: 'adjust',
        detail: `重心上升约 ${(rise * 100).toFixed(1)}% 画面高度，膝关节伸展变化约 ${rounded(kneeDelta)}°。`,
        suggestion: '先屈膝下沉，再通过蹬地、送髋把身体带起来，不要只用手臂发力。',
        weight: 15,
      });
    } else {
      findings.push({
        id: 'leg-drive',
        title: '蹬地送髋',
        status: 'risk',
        detail: `动作中没有明显重心上升（约 ${(rise * 100).toFixed(1)}%）或屈膝伸展。`,
        suggestion: '垫球时先屈膝，触球瞬间蹬地送髋，体会上下肢协调发力。',
        weight: 15,
      });
    }
  }

  if (view !== 'side') {
    findings.push({
      id: 'torso',
      title: '身体前倾',
      status: 'info',
      detail: '当前视角不是纯侧面，前倾判断容易和左右晃动混淆，因此不做评分。',
      suggestion: '建议从侧面拍摄并让全身入镜。',
    });
  } else {
    const lean = torsoLeanAngle(platform);
    if (lean === null) {
      findings.push({
        id: 'torso',
        title: '身体前倾',
        status: 'info',
        detail: '躯干关键点不够清晰，无法判断身体前倾。',
      });
    } else if (lean > LIMITS.torsoLeanRisk) {
      findings.push({
        id: 'torso',
        title: '身体前倾',
        status: 'risk',
        detail: `躯干与竖直方向约 ${rounded(lean)}°，前倾或弯腰过大。`,
        suggestion: '保持含胸收腹、重心稍前移，但不要弯腰趴下去。',
        weight: 15,
      });
    } else if (lean < LIMITS.torsoLeanGoodMin || lean > LIMITS.torsoLeanGoodMax) {
      findings.push({
        id: 'torso',
        title: '身体前倾',
        status: 'adjust',
        detail: `躯干与竖直方向约 ${rounded(lean)}°，${lean < LIMITS.torsoLeanGoodMin ? '身体偏直' : '前倾略多'}。`,
        suggestion: '准备时含胸收腹、重心稍向前，不要完全直立或后仰。',
        weight: 15,
      });
    } else {
      findings.push({
        id: 'torso',
        title: '身体前倾',
        status: 'good',
        detail: `躯干与竖直方向约 ${rounded(lean)}°，前倾角度合适。`,
        weight: 15,
      });
    }
  }

  const shoulderGap = earShoulderGapRatio(platform);
  if (shoulderGap === null) {
    findings.push({
      id: 'shoulder',
      title: '提肩（建议项）',
      status: 'info',
      advisory: true,
      detail: '耳部关键点不够清晰，未判断肩部高度；做平台时可以轻微提肩、顶肘。',
      suggestion: '轻微提肩即可，注意不要耸肩。',
    });
  } else if (shoulderGap > LIMITS.shoulderRaiseThreshold) {
    findings.push({
      id: 'shoulder',
      title: '提肩（建议项）',
      status: 'adjust',
      advisory: true,
      detail: `肩部相对偏低（耳肩距离约相当于躯干长的 ${rounded(shoulderGap * 100)}%），可以轻微提肩、顶肘让平台更稳。`,
      suggestion: '轻微提肩即可，不要耸肩；重点是肘关节夹紧、前臂端平。',
    });
  } else {
    findings.push({
      id: 'shoulder',
      title: '提肩（建议项）',
      status: 'good',
      advisory: true,
      detail: '肩部有轻微提起，保持放松、不要耸肩即可。',
    });
  }

  const scored = findings.filter(
    (finding): finding is ReviewFinding & { weight: number } =>
      !finding.advisory && typeof finding.weight === 'number' && finding.status !== 'info',
  );
  const totalWeight = scored.reduce((total, finding) => total + finding.weight, 0);
  const factors: Record<'good' | 'adjust' | 'risk', number> = { good: 1, adjust: 0.65, risk: 0.25 };
  const score =
    totalWeight > 0
      ? Math.round(
          (scored.reduce(
            (total, finding) => total + finding.weight * factors[finding.status as 'good' | 'adjust' | 'risk'],
            0,
          ) /
            totalWeight) *
            100,
        )
      : null;
  const issuesCount = scored.filter((finding) => finding.status !== 'good').length;
  let summary: string;
  if (score === null) {
    summary = '这一帧没有足够可评分的姿态指标，请换个角度重新拍摄。';
  } else if (score >= 85) {
    summary = issuesCount === 0 ? '平台姿态整体稳定，继续保持这个节奏。' : '整体姿势比较稳定，把提示项微调一下会更顺。';
  } else if (score >= 70) {
    summary = `基础动作已经成型，按下面的提示调整 ${issuesCount} 处细节。`;
  } else {
    summary = '先打好屈膝准备和手臂平台，再逐步把蹬地送髋连贯起来。';
  }

  return {
    canReview: true,
    summary,
    score,
    quality,
    keyframes,
    findings,
    notes: REVIEW_NOTES,
  };
}
