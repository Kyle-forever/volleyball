import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { reviewCloud, type Report } from '../services/poseAnalyzer';
interface PoseReviewModalProps {
  onClose: () => void;
}
type PoseAnalysisProgress = { phase: 'video'; percent: number; message: string };
type ReviewOutput = { review: Report; fileName: string };
export function PoseReviewModal({ onClose }: PoseReviewModalProps) {
  const [consent, setConsent] = useState(false);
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
    setConsent(false);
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
    setConsent(false);
    setFile(next);
    setStage('idle');
    setOutput(null);
    setError('');
    setProgress({ phase: 'video', percent: 0, message: '' });
  };

  const startAnalysis = async () => {
    if (!file || !consent || stage === 'analyzing') return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStage('analyzing');
    setError('');
    setOutput(null);
    setProgress({ phase: 'video', percent: 0, message: '准备分析视频…' });
    try {
      const review = await reviewCloud(file, controller.signal, (n) => {
        if (aliveRef.current && !controller.signal.aborted)
          setProgress({
            phase: 'video',
            percent: n === 12 ? 80 : n * 5,
            message: n === 12 ? 'DeepSeek 正在分析动作…' : '正在提取画面 ' + n + '/12',
          });
      });
      if (!aliveRef.current || controller.signal.aborted) return;
      setOutput({ review, fileName: file.name });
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
            <p className="pose-kicker">DeepSeek Flash · 云端复盘</p>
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
                <h3>{output.review.valid ? '垫球动作复盘' : '未能确认完整垫球动作，本次不评分'}</h3>
                <p>{output.review.summary}</p>
              </div>
              {output.review.valid && (
                <div className="pose-score">
                  <b>{output.review.score}</b>
                  <span>AI 参考分</span>
                </div>
              )}
            </div>
            <h3>{output.review.valid ? '练习建议' : '重拍建议'}</h3>
            <p>{output.review.advice}</p>
            <details>
              <summary>查看本次分析的 12 张截图</summary>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 6 }}>
                {output.review.frames.map((src, i) => (
                  <div key={i}>
                    <img src={src} alt={'第 ' + (i + 1) + ' 帧'} style={{ width: '100%' }} />
                    {i + 1}
                    {output.review.valid && i + 1 === output.review.start
                      ? ' · 开始'
                      : output.review.valid && i + 1 === output.review.end
                        ? ' · 结束'
                        : ''}
                  </div>
                ))}
              </div>
            </details>
            <p className="pose-meta">截图可能遗漏触球瞬间，评分仅供练习参考。</p>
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
              选择 5–15 秒的垫球视频，人物尽量全身入镜，镜头可从侧面固定拍摄。请先登录野球局。浏览器会等间隔截取 12
              张画面，经 Supabase 发送到 DeepSeek 分析，不发送原视频。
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
                <p className="pose-progress-hint">取消可停止等待，已经发送的截图无法撤回。</p>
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
                <p className="pose-pick-tip">最多 15 秒、300 MB，建议使用 MP4。</p>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 14, lineHeight: 1.6 }}>
                  <input
                    style={{ width: 18, height: 18, flexShrink: 0 }}
                    type="checkbox"
                    checked={consent}
                    disabled={!file}
                    onChange={(e) => setConsent(e.target.checked)}
                  />
                  我已获得画面中相关人员的同意，并同意发送 12 张截图至 DeepSeek 进行云端分析。
                </label>
                {error && (
                  <p className="modal-error pose-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="pose-actions">
                  <button type="button" className="btn" onClick={handleClose}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!file || !consent}
                    onClick={() => void startAnalysis()}
                  >
                    {stage === 'error' ? '重新分析' : '开始分析'}
                  </button>
                </div>
              </div>
            )}

            <ul className="pose-notes">
              <li>当前先支持垫球动作；发球和扣球会在后续阶段加入。</li>
              <li>请只拍摄一个人和一次完整动作，避免出现旁人及隐私信息。</li>
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
