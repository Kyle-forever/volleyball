import { describe, expect, it } from 'vitest';
import { reviewBump } from './bumpReview';
import { POSE, type PoseFrame, type PosePoint } from './pose';

type PoseKind = 'prep' | 'platform' | 'finish' | 'bad';

interface FrameOptions {
  shouldersLow?: boolean;
  frontView?: boolean;
  hideLegs?: boolean;
}

function makeFrame(kind: PoseKind, timeMs: number, options: FrameOptions = {}): PoseFrame {
  const world: PosePoint[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const put = (index: number, x: number, y: number) => {
    world[index] = { x, y, z: 0, visibility: 0.99 };
  };
  const shoulderHalf = options.frontView ? 0.2 : 0.05;
  const shoulderMidX = 0.05;
  put(POSE.leftShoulder, shoulderMidX - shoulderHalf, -0.5);
  put(POSE.rightShoulder, shoulderMidX + shoulderHalf, -0.5);
  put(POSE.leftHip, -0.03, 0);
  put(POSE.rightHip, 0.03, 0);
  put(POSE.leftEar, 0.02, options.shouldersLow ? -0.75 : -0.66);
  put(POSE.rightEar, 0.08, options.shouldersLow ? -0.75 : -0.66);

  if (kind === 'bad') {
    put(POSE.leftElbow, 0.16, -0.52);
    put(POSE.rightElbow, 0.16, -0.52);
    put(POSE.leftWrist, 0.28, -0.3);
    put(POSE.rightWrist, 0.35, -0.3);
  } else if (kind === 'prep') {
    put(POSE.leftElbow, 0.16, -0.52);
    put(POSE.rightElbow, 0.16, -0.52);
    put(POSE.leftWrist, 0.28, -0.3);
    put(POSE.rightWrist, 0.35, -0.3);
  } else if (kind === 'finish') {
    put(POSE.leftElbow, 0.14, -0.42);
    put(POSE.rightElbow, 0.14, -0.42);
    put(POSE.leftWrist, 0.24, -0.25);
    put(POSE.rightWrist, 0.3, -0.25);
  } else {
    put(POSE.leftElbow, 0.22, -0.5);
    put(POSE.rightElbow, 0.22, -0.5);
    put(POSE.leftWrist, 0.44, -0.48);
    put(POSE.rightWrist, 0.44, -0.48);
  }

  if (kind === 'prep') {
    put(POSE.leftKnee, 0.14, 0.2);
    put(POSE.rightKnee, 0.16, 0.2);
    put(POSE.leftAnkle, 0.04, 0.42);
    put(POSE.rightAnkle, 0.06, 0.42);
  } else {
    put(POSE.leftKnee, 0.02, 0.23);
    put(POSE.rightKnee, 0.04, 0.23);
    put(POSE.leftAnkle, 0.02, 0.45);
    put(POSE.rightAnkle, 0.04, 0.45);
  }

  if (options.hideLegs) {
    for (const index of [POSE.leftKnee, POSE.rightKnee, POSE.leftAnkle, POSE.rightAnkle]) {
      world[index] = { x: 0, y: 0, z: 0, visibility: 0 };
    }
  }

  const shiftY = kind === 'prep' ? 0.05 : kind === 'platform' ? 0.02 : kind === 'finish' ? 0 : 0.02;
  const landmarks = world.map((point) => ({
    ...point,
    x: 0.5 + point.x * 0.25,
    y: 0.55 + point.y * 0.25 + shiftY,
  }));
  return { timeMs, landmarks, world, aspect: 1 };
}

function goodSequence(options: FrameOptions = {}): PoseFrame[] {
  const kinds: PoseKind[] = [
    'prep',
    'prep',
    'prep',
    'platform',
    'platform',
    'platform',
    'platform',
    'platform',
    'platform',
    'finish',
  ];
  return kinds.map((kind, index) => makeFrame(kind, index * 100, options));
}

function badSequence(): PoseFrame[] {
  return Array.from({ length: 10 }, (_, index) => makeFrame('bad', index * 100, { shouldersLow: true }));
}

describe('bump review', () => {
  it('refuses to score when too few usable frames are available', () => {
    const empty = reviewBump([]);
    expect(empty.canReview).toBe(false);
    expect(empty.score).toBeNull();
    expect(empty.findings).toHaveLength(0);
    expect(empty.summary).toContain('有效姿态不足');

    const short = reviewBump(goodSequence().slice(0, 3));
    expect(short.canReview).toBe(false);
    expect(short.quality.validFrames).toBe(3);
  });

  it('recognizes a clean platform and picks meaningful keyframes', () => {
    const result = reviewBump(goodSequence());
    expect(result.canReview).toBe(true);
    expect(result.score).toBe(100);
    expect(result.quality.view).toBe('side');
    expect(result.quality.legsVisible).toBe(true);
    expect(result.quality.issues).toEqual([]);
    expect(result.keyframes.prep?.timeMs).toBe(0);
    expect(result.keyframes.platform?.timeMs).toBe(300);
    expect(result.keyframes.finish?.timeMs).toBe(900);

    const byId = Object.fromEntries(result.findings.map((finding) => [finding.id, finding]));
    expect(byId.knee.status).toBe('good');
    expect(byId.elbow.status).toBe('good');
    expect(byId['wrist-gap'].status).toBe('good');
    expect(byId.forearm.status).toBe('good');
    expect(byId['leg-drive'].status).toBe('good');
    expect(byId.torso.status).toBe('good');
    expect(byId.shoulder.advisory).toBe(true);
    expect(byId.shoulder.weight).toBeUndefined();
  });

  it('keeps shoulder elevation as an advisory that does not change the score', () => {
    const clean = reviewBump(goodSequence());
    const lowShoulders = reviewBump(goodSequence({ shouldersLow: true }));
    const shoulder = lowShoulders.findings.find((finding) => finding.id === 'shoulder');
    expect(shoulder?.advisory).toBe(true);
    expect(shoulder?.status).toBe('adjust');
    expect(lowShoulders.score).toBe(clean.score);
  });

  it('skips forward-lean scoring when the video is filmed from the front', () => {
    const result = reviewBump(goodSequence({ frontView: true }));
    expect(result.canReview).toBe(true);
    expect(result.quality.view).toBe('front');
    expect(result.findings.find((finding) => finding.id === 'torso')?.status).toBe('info');
    expect(result.quality.issues.some((issue) => issue.includes('建议从侧面拍摄'))).toBe(true);
  });

  it('flags bent elbows, spread wrists, tilted forearms, and straight legs', () => {
    const result = reviewBump(badSequence());
    expect(result.canReview).toBe(true);
    expect(result.score).not.toBeNull();
    expect(result.score as number).toBeLessThan(60);
    const byId = Object.fromEntries(result.findings.map((finding) => [finding.id, finding]));
    expect(byId.knee.status).toBe('risk');
    expect(byId.elbow.status).toBe('risk');
    expect(byId['wrist-gap'].status).toBe('risk');
    expect(byId.forearm.status).toBe('risk');
    expect(byId['leg-drive'].status).toBe('risk');
    expect(byId.shoulder.status).toBe('adjust');
  });

  it('does not score knee and leg-drive checks when legs are out of frame', () => {
    const result = reviewBump(goodSequence({ hideLegs: true }));
    expect(result.canReview).toBe(true);
    expect(result.quality.legsVisible).toBe(false);
    expect(result.quality.issues.some((issue) => issue.includes('腿部'))).toBe(true);
    const byId = Object.fromEntries(result.findings.map((finding) => [finding.id, finding]));
    expect(byId.knee.status).toBe('info');
    expect(byId.knee.weight).toBeUndefined();
    expect(byId['leg-drive'].status).toBe('info');
  });
});
