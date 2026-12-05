'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Download, FilePenLine, LoaderCircle, Undo2 } from 'lucide-react';
import { countCharacters, MAX_CHARS } from '../lib/analysis';
import { fileMethod, type SourceDocument } from '../lib/document-input';
import styles from './RevisionDownload.module.css';

type Format = 'preserve' | 'docx';
interface Props {
  source: SourceDocument | null;
  text: string;
  appliedCount?: number;
  onUndo?: () => void;
}

export default function RevisionDownload({
  source,
  text,
  appliedCount = 0,
  onUndo,
}: Props) {
  const id = useId();
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<Format | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const ext = source ? fileMethod(source.file) : null;
  const preserve = ext === 'docx' || ext === 'hwpx';
  const tooLong = countCharacters(text) > MAX_CHARS;

  useEffect(() => {
    setPending(null);
    setMessage('');
    setError('');
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [source, text]);

  async function download(mode: Format) {
    if (active.current || !text.trim() || tooLong) return;
    const controller = new AbortController();
    active.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 60000);
    setPending(mode);
    setError('');
    setMessage('');
    try {
      const data = new FormData();
      data.set('mode', mode);
      data.set('revisedText', text);
      if (mode === 'preserve' && source) {
        data.set('file', source.file, 'document.' + ext);
        data.set('originalText', source.text);
      }
      const response = await fetch('/api/revision/', {
        method: 'POST',
        body: data,
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(
          detail?.error || '수정본을 만들지 못했습니다. 다시 시도해 주세요.',
        );
      }
      const blob = await response.blob();
      if (active.current !== controller) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const stem = source?.file.name.replace(/\.[^.]*$/u, '') || '과제';
      link.href = url;
      link.download = stem + '-수정본.' + (mode === 'preserve' ? ext : 'docx');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      setMessage('수정본 다운로드를 시작했습니다.');
    } catch (cause) {
      if (active.current === controller)
        setError(
          controller.signal.aborted
            ? '수정본 생성 시간이 길어 중단했습니다. 다시 시도해 주세요.'
            : cause instanceof Error
              ? cause.message
              : '다운로드에 실패했습니다.',
        );
    } finally {
      window.clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setPending(null);
      }
    }
  }

  return (
    <section className={styles.panel} aria-labelledby={id}>
      <div>
        <h2 id={id}>
          <FilePenLine size={19} aria-hidden="true" /> 과제 수정본
        </h2>
        <p>
          {source?.file.name && <strong>{source.file.name} · </strong>}
          {preserve
            ? 'Word·한글 문서의 서식을 살린 사본을 저장할 수 있습니다.'
            : '현재 본문을 편집 가능한 Word 문서로 저장할 수 있습니다.'}
        </p>
        {appliedCount > 0 && (
          <p role="status">
            개선 문장 {appliedCount}개를 반영했습니다. 현재 검사 수치는 수정 전
            글 기준입니다.
          </p>
        )}
        {!!source?.warnings.length && (
          <details>
            <summary>파일 읽기 안내</summary>
            <ul>
              {source.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <div className={styles.actions}>
        {onUndo && appliedCount > 0 && (
          <button type="button" onClick={onUndo}>
            <Undo2 size={15} aria-hidden="true" /> 제안 적용 되돌리기
          </button>
        )}
        {preserve && (
          <button
            type="button"
            className={styles.primary}
            disabled={!!pending || tooLong || !text.trim()}
            onClick={() => download('preserve')}
          >
            {pending === 'preserve' ? (
              <LoaderCircle size={16} aria-hidden="true" />
            ) : (
              <Download size={16} aria-hidden="true" />
            )}{' '}
            원본 서식으로 다운로드
          </button>
        )}
        <button
          type="button"
          className={preserve ? undefined : styles.primary}
          disabled={!!pending || tooLong || !text.trim()}
          onClick={() => download('docx')}
        >
          <Download size={16} aria-hidden="true" /> 본문 DOCX 다운로드
        </button>
      </div>
      <small>
        {tooLong
          ? '다운로드할 본문을 20,000자 이내로 줄여 주세요.'
          : '다운로드 요청 시 수정한 본문을 서버에서 처리합니다. 원본 서식을 선택하면 원본 파일도 함께 보냅니다.'}
      </small>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
