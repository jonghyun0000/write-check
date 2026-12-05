'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Timer } from 'lucide-react';
import styles from './AnalysisProgress.module.css';

interface AnalysisProgressProps {
  mode: 'advanced' | 'basic';
  phase: 'file' | 'analysis' | 'fallback';
  startedAt: number;
  onCancel: () => void;
}

export default function AnalysisProgress({
  mode,
  phase,
  startedAt,
  onCancel,
}: AnalysisProgressProps) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    let tick: number;
    function refresh() {
      window.clearTimeout(tick);
      const milliseconds = Math.max(0, Date.now() - startedAt);
      setElapsed(Math.floor(milliseconds / 1000));
      if (document.visibilityState === 'visible') {
        tick = window.setTimeout(refresh, 1000 - (milliseconds % 1000));
      }
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(tick);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [startedAt]);

  let status =
    mode === 'advanced'
      ? 'GPT 고급 분석 결과를 기다리고 있습니다.'
      : '문장별 기본 점검 결과를 기다리고 있습니다.';
  if (phase === 'file') status = '파일에서 검사할 본문을 읽고 있습니다.';
  if (phase === 'fallback')
    status = 'GPT 응답을 받지 못해 같은 글로 기본 점검을 이어갑니다.';

  return (
    <section className={styles.screen} aria-labelledby={id + '-title'}>
      <div className={styles.card}>
        <div className={styles.visual} aria-hidden="true">
          <div className={styles.paper}>
            <img
              className={styles.mark}
              src="/mark.svg"
              alt=""
              width="28"
              height="28"
            />
            <div className={styles.lines}>
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className={styles.scan} />
          </div>
        </div>
        <div className={styles.content}>
          <h1 id={id + '-title'} ref={heading} tabIndex={-1}>
            과제 검사 중
          </h1>
          <p className={styles.status} role="status">
            {status}
          </p>
          <div className={styles.clock}>
            <span className={styles.label} id={id + '-elapsed'}>
              <Timer size={16} aria-hidden="true" /> 경과 시간
            </span>
            <time
              className={styles.time}
              role="timer"
              aria-live="off"
              aria-labelledby={id + '-elapsed'}
              dateTime={'PT' + elapsed + 'S'}
            >
              <strong>{elapsed}</strong>
              <span>초</span>
            </time>
          </div>
          <p className={styles.hint}>
            {elapsed >= 25 ? '아직 처리 중입니다. ' : ''}
            완료되면 검사 결과가 자동으로 열립니다.
          </p>
          <button type="button" className={styles.cancel} onClick={onCancel}>
            검사 취소
          </button>
        </div>
      </div>
    </section>
  );
}
