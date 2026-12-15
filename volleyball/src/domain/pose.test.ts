import { describe, expect, it } from 'vitest';
import { angleDegrees, viewFromRatio, viewRatio, type PoseFrame, type PosePoint } from './pose';

function point(x: number, y: number, z = 0, visibility = 0.99): PosePoint {
  return { x, y, z, visibility };
}

function blank(): PosePoint[] {
  return Array.from({ length: 33 }, () => point(0, 0, 0, 0));
}

describe('pose geometry', () => {
  it('computes the angle at a joint', () => {
    const angle = angleDegrees(point(1, 0), point(0, 0), point(0, 1));
    expect(angle).toBeCloseTo(90, 5);
  });

  it('detects side and front camera views from shoulder overlap', () => {
    const side = blank();
    side[11] = point(0.5, 0.425);
    side[12] = point(0.525, 0.425);
    side[23] = point(0.4925, 0.55);
    side[24] = point(0.5075, 0.55);
    const sideFrame: PoseFrame = { timeMs: 0, landmarks: side, aspect: 1 };
    expect(viewRatio(sideFrame)).not.toBeNull();
    expect(viewRatio(sideFrame) as number).toBeLessThan(0.55);
    expect(viewFromRatio(viewRatio(sideFrame))).toBe('side');

    const front = blank();
    front[11] = point(0.4625, 0.425);
    front[12] = point(0.5625, 0.425);
    front[23] = point(0.4925, 0.55);
    front[24] = point(0.5075, 0.55);
    const frontFrame: PoseFrame = { timeMs: 0, landmarks: front, aspect: 1 };
    expect(viewRatio(frontFrame)).not.toBeNull();
    expect(viewRatio(frontFrame) as number).toBeGreaterThan(0.75);
    expect(viewFromRatio(viewRatio(frontFrame))).toBe('front');
  });
});
