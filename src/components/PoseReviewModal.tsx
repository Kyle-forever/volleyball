import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { reviewBump, type BumpReviewResult, type FindingStatus } from '../domain/bumpReview';
import { analyzePoseVideo, type PoseAnalysisProgress } from '../services/poseAnalyzer';
import { PoseSkeleton } from './PoseSkeleton';

interface PoseReviewModalProps {
  onClose: () => void;
}

interface ReviewOutput {
  review: BumpReviewResult;
  truncated: boolean;
  fileName: string;
}

const STATUS_LABEL: Record<FindingStatus, string> = {
  good: '做得稳',
  adjust: '可以调整',
  risk: '需要注意',
  info: '提示',
};

const VIEW_LABEL: Record<BumpReviewResult['quality']['view'], string> = {
  side: '侧面视角',
  front: '正面视角',
  angled: '斜侧视角',
  unknown: '视角未知',
};

export function PoseReviewModal({ onClose }: PoseReviewModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [stage, setStage] = useState<'idle' | 'analyzing' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState<PoseAnalysisProgress>({
    phase: 'video',
    percent: 0,
    message: '',
  });
  const [output, setOutput] = useState<ReviewOutput | null>(null);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aliveRef = useRef(true);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    aliveRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        abortRef.current?.abort();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      aliveRef.current = false;
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      abortRef.current?.abort();
    };
  }, []);

  const handleClose = () => {
    abortRef.current?.abort();
    onClose();
  };

  const resetSelection = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setFile(null);
    setStage('idle');
    setOutput(null);
    setError('');
    setProgress({ phase: 'video', percent: 0, message: '' });
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    if (!next) return;
    if (next.type && !next.type.startsWith('video/')) {
      setError('请选择视频文件');
      event.target.value = '';
      return;
    }
    abortRef.current?.abort();
    abortRef.current = null;
    setFile(next);
    setStage('idle');
    setOutput(null);
    setError('');
    setProgress({ phase: 'video', percent: 0, message: '' });
  };

  const startAnalysis = async () => {
    if (!file || stage === 'analyzing') return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStage('analyzing');
    setError('');
    setOutput(null);
    setProgress({ phase: 'video', percent: 0, message: '准备分析视频…' });
    try {
      const analysis = await analyzePoseVideo({
        file,
        signal: controller.signal,
        onProgress: (next) => {
          if (aliveRef.current && !controller.signal.aborted) setProgress(next);
        },
      });
      if (!aliveRef.current || controller.signal.aborted) return;
      const review = reviewBump(analysis.frames);
      setOutput({ review, truncated: analysis.truncated, fileName: file.name });
      setStage('done');
    } catch (cause) {
      if (controller.signal.aborted || (cause instanceof DOMException && cause.name === 'AbortError')) return;
      if (!aliveRef.current) return;
      setError(cause instanceof Error ? cause.message : '分析失败，请重试');
      setStage('error');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancelAnalysis = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStage('idle');
    setError('');
    setProgress({ phase: 'video', percent: 0, message: '' });
  };

  return (
    <div
      className="modal-back"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && handleClose()}
    >
      <section
        ref={dialogRef}
        className="modal pose-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pose-title"
        tabIndex={-1}
      >
        <div className="pose-head">
          <div>
            <p className="pose-kicker">本机分析 · 视频不上传</p>
            <h2 id="pose-title">排球垫球动作分析</h2>
          </div>
          <button type="button" className="btn ghost pose-close" aria-label="关闭复盘" onClick={handleClose}>
            ×
          </button>
        </div>

        {stage === 'done' && output ? (
          <div className="pose-result">
            <p className="pose-result-file">{output.fileName}</p>
            <div className="pose-result-head">
              <div>
                <h3>{output.review.summary}</h3>
                <p className="pose-meta">
                  有效姿态 {output.review.quality.validFrames}/{output.review.quality.totalFrames} 帧 ·{' '}
                  {VIEW_LABEL[output.review.quality.view]}
                </p>
              </div>
              {output.review.score !== null && (
                <div className="pose-score" aria-label={`姿态参考分 ${output.review.score}`}>
                  <b>{output.review.score}</b>
                  <span>姿态参考分</span>
                </div>
              )}
            </div>

            {output.truncated && <p className="pose-warning">视频较长，本次只分析前 15 秒。</p>}
            {output.review.quality.issues.length > 0 && (
              <ul className="pose-warnings">
                {output.review.quality.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}

            {output.review.canReview && (
              <>
                <div className="pose-frames">
                  <figure>
                    <PoseSkeleton frame={output.review.keyframes.prep} label="准备" />
                    <figcaption>准备 · 最低重心</figcaption>
                  </figure>
                  <figure>
                    <PoseSkeleton frame={output.review.keyframes.platform} label="平台" />
                    <figcaption>平台 · 手臂姿态</figcaption>
                  </figure>
                  <figure>
                    <PoseSkeleton frame={output.review.keyframes.finish} label="结束" />
                    <figcaption>结束 · 收尾姿态</figcaption>
                  </figure>
                </div>
                <p className="pose-frames-note">以上为关键帧的骨架示意，不是原视频画面。</p>

                <div className="pose-findings">
                  {output.review.findings.map((finding) => (
                    <article
                      key={finding.id}
                      className={`pose-finding ${finding.status}${finding.advisory ? ' is-advisory' : ''}`}
                    >
                      <div className="pose-finding-head">
                        <b>{finding.title}</b>
                        <span className={`finding-badge ${finding.status}`}>{STATUS_LABEL[finding.status]}</span>
                        {finding.advisory && <em>建议项 · 不计分</em>}
                      </div>
                      <p>{finding.detail}</p>
                      {finding.suggestion && <p className="pose-suggestion">{finding.suggestion}</p>}
                    </article>
                  ))}
                </div>
              </>
            )}

            <ul className="pose-notes">
              {output.review.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
            <div className="pose-actions">
              <button type="button" className="btn" onClick={resetSelection}>
                换一个视频
              </button>
              <button type="button" className="btn primary" onClick={handleClose}>
                完成
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="pose-intro">
              选择 5–15 秒的垫球视频，人物尽量全身入镜，镜头可从侧面固定拍摄。视频只在浏览器本机分析，不会上传或保存。
            </p>

            {stage === 'analyzing' ? (
              <div className="pose-progress">
                <p className="pose-file-name">{file?.name}</p>
                <div
                  className="pose-progress-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress.percent}
                >
                  <span style={{ width: `${progress.percent}%` }} />
                </div>
                <p className="pose-progress-message">{progress.message}</p>
                <p className="pose-progress-hint">首次分析需要加载本地姿态模型，耗时会长一点，请稍候。</p>
                <div className="pose-actions">
                  <button type="button" className="btn" onClick={cancelAnalysis}>
                    取消分析
                  </button>
                </div>
              </div>
            ) : (
              <div className="pose-pick">
                <input
                  ref={inputRef}
                  id="pose-file"
                  className="pose-file-input"
                  type="file"
                  accept="video/*"
                  onChange={handleFileChange}
                />
                <label htmlFor="pose-file" className={file ? 'btn pose-pick-label' : 'btn primary pose-pick-label'}>
                  {file ? '重新选择视频' : '选择垫球视频'}
                </label>
                <span className="pose-file-name">{file ? file.name : '还没有选择视频'}</span>
                <p className="pose-pick-tip">支持手机/电脑里的常见视频文件，建议文件不要过大。</p>
                {error && (
                  <p className="modal-error pose-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="pose-actions">
                  <button type="button" className="btn" onClick={handleClose}>
                    取消
                  </button>
                  <button type="button" className="btn primary" disabled={!file} onClick={() => void startAnalysis()}>
                    {stage === 'error' ? '重新分析' : '开始分析'}
                  </button>
                </div>
              </div>
            )}

            <ul className="pose-notes">
              <li>当前先支持垫球动作；发球和扣球会在后续阶段加入。</li>
              <li>画面里看不到排球，结果只能作为身体姿态参考，不能判断触球时机或球的落点。</li>
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
