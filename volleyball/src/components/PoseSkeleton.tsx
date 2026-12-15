import { useEffect, useRef } from 'react';
import { POSE, type PoseFrame } from '../domain/pose';

const WIDTH = 280;
const HEIGHT = 280;
const PADDING = 28;
const MIN_VISIBILITY = 0.3;

const BONES: Array<[number, number]> = [
  [POSE.leftShoulder, POSE.rightShoulder],
  [POSE.leftShoulder, POSE.leftHip],
  [POSE.rightShoulder, POSE.rightHip],
  [POSE.leftHip, POSE.rightHip],
  [POSE.leftShoulder, POSE.leftElbow],
  [POSE.leftElbow, POSE.leftWrist],
  [POSE.rightShoulder, POSE.rightElbow],
  [POSE.rightElbow, POSE.rightWrist],
  [POSE.leftHip, POSE.leftKnee],
  [POSE.leftKnee, POSE.leftAnkle],
  [POSE.rightHip, POSE.rightKnee],
  [POSE.rightKnee, POSE.rightAnkle],
];

const JOINTS = [
  POSE.leftShoulder,
  POSE.rightShoulder,
  POSE.leftElbow,
  POSE.rightElbow,
  POSE.leftWrist,
  POSE.rightWrist,
  POSE.leftHip,
  POSE.rightHip,
  POSE.leftKnee,
  POSE.rightKnee,
  POSE.leftAnkle,
  POSE.rightAnkle,
];

export function PoseSkeleton({ frame, label }: { frame: PoseFrame | null; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = WIDTH * dpr;
    canvas.height = HEIGHT * dpr;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = '#f3f0e7';
    context.fillRect(0, 0, WIDTH, HEIGHT);

    const points = frame?.landmarks ?? [];
    const usable = JOINTS.map((index) => points[index]).filter((point): point is NonNullable<typeof point> =>
      Boolean(point && point.visibility >= MIN_VISIBILITY),
    );
    if (usable.length === 0) {
      context.fillStyle = '#73796f';
      context.font = "500 13px 'Microsoft YaHei', sans-serif";
      context.textAlign = 'center';
      context.fillText('未识别到完整姿态', WIDTH / 2, HEIGHT / 2);
      return;
    }

    const xs = usable.map((point) => point.x);
    const ys = usable.map((point) => point.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(0.001, maxX - minX);
    const spanY = Math.max(0.001, maxY - minY);
    const scale = Math.min((WIDTH - PADDING * 2) / spanX, (HEIGHT - PADDING * 2) / spanY);
    const offsetX = (WIDTH - spanX * scale) / 2 - minX * scale;
    const offsetY = (HEIGHT - spanY * scale) / 2 - minY * scale;
    const toCanvas = (point: { x: number; y: number }) => ({
      x: point.x * scale + offsetX,
      y: point.y * scale + offsetY,
    });

    context.lineCap = 'round';
    context.lineWidth = 5;
    context.strokeStyle = '#3f5648';
    for (const [a, b] of BONES) {
      const pa = points[a];
      const pb = points[b];
      if (!pa || !pb || pa.visibility < MIN_VISIBILITY || pb.visibility < MIN_VISIBILITY) continue;
      const start = toCanvas(pa);
      const end = toCanvas(pb);
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
    }

    for (const index of JOINTS) {
      const point = points[index];
      if (!point || point.visibility < MIN_VISIBILITY) continue;
      const position = toCanvas(point);
      context.beginPath();
      context.arc(position.x, position.y, 5.5, 0, Math.PI * 2);
      context.fillStyle = '#f3f0e7';
      context.fill();
      context.lineWidth = 2.5;
      context.strokeStyle = '#b96b4f';
      context.stroke();
    }
  }, [frame]);

  return <canvas ref={canvasRef} className="pose-skeleton" role="img" aria-label={`${label}姿态骨架示意`} />;
}
