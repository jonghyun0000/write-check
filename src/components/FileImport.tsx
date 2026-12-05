'use client';

import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { FileUp, LoaderCircle, Upload, X } from 'lucide-react';
import styles from './FileImport.module.css';

import {
  readDocumentFile,
  type FileContents,
  type SelectedDocument,
  type SourceDocument,
} from '../lib/document-input';

interface FileImportProps {
  selected: SelectedDocument | null;
  onSelect: (value: SelectedDocument | null) => void;
  onImport: (document: SourceDocument) => void;
  onPreviewPending: (value: boolean) => void;
  disabled: boolean;
  hasDraft: boolean;
}

const fileTypes = ['docx', 'doc', 'hwp', 'hwpx', 'pdf'];
const maxBytes = 4_000_000;

export default function FileImport({
  onImport,
  selected,
  onSelect,
  onPreviewPending,
  disabled,
  hasDraft,
}: FileImportProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController | null>(null);
  const file = selected?.file ?? null;
  const preview = selected?.preview;
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [applied, setApplied] = useState(false);
  const dragDepth = useRef(0);

  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  useEffect(() => {
    if (!disabled) return;
    active.current?.abort();
    active.current = null;
    setPending(false);
    setDragging(false);
    dragDepth.current = 0;
  }, [disabled]);

  useEffect(() => {
    onPreviewPending(pending);
    return () => onPreviewPending(false);
  }, [pending, onPreviewPending]);

  function reset() {
    active.current?.abort();
    active.current = null;
    onSelect(null);
    setPending(false);
    setError('');
    setApplied(false);
    if (input.current) input.current.value = '';
  }

  function selectFiles(files: FileList | null) {
    if (disabled || !files?.length) return;
    const selected = files[0];
    const fileCount = files.length;
    reset();
    const extension = selected.name.split('.').pop()?.toLowerCase() ?? '';
    if (fileCount !== 1) return setError('한 번에 파일 하나를 선택해 주세요.');
    if (!selected.name.includes('.') || !fileTypes.includes(extension))
      return setError(
        'DOCX, Word 97–2003 DOC, HWP, HWPX, PDF 파일을 선택해 주세요.',
      );
    if (!selected.size)
      return setError(
        '파일이 비어 있습니다. 본문이 있는 파일을 선택해 주세요.',
      );
    if (selected.size > maxBytes)
      return setError('4 MB(4,000,000바이트) 이하의 문서를 선택해 주세요.');
    onSelect({ file: selected });
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    selectFiles(event.dataTransfer.files);
  }

  async function extract() {
    if (!file || disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError('');
    try {
      const contents: FileContents = await readDocumentFile(
        file,
        controller.signal,
      );
      if (controller === active.current) onSelect({ file, preview: contents });
    } catch (cause) {
      if (controller === active.current)
        setError(
          controller.signal.aborted
            ? '파일 추출 응답이 늦어 중단했습니다. 입력하던 글은 그대로입니다. 같은 파일로 다시 시도할 수 있습니다.'
            : cause instanceof TypeError
              ? '서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.'
              : cause instanceof Error
                ? cause.message
                : '문서를 처리할 수 없습니다.',
        );
    } finally {
      if (controller === active.current) {
        active.current = null;
        setPending(false);
      }
    }
  }

  return (
    <section className={styles.box} aria-label="파일에서 본문 가져오기">
      <div
        className={styles.drop}
        data-dragging={dragging}
        onDragOver={(e) => e.preventDefault()}
        onDragEnter={(e) => {
          e.preventDefault();
          if (!disabled && e.dataTransfer.types.includes('Files')) {
            dragDepth.current++;
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setDragging(false);
        }}
        onDrop={onDrop}
      >
        <input
          ref={input}
          type="file"
          accept={fileTypes.map((t) => '.' + t).join(',')}
          hidden
          disabled={disabled}
          aria-label="본문을 가져올 문서"
          onChange={(e) => selectFiles(e.currentTarget.files)}
        />
        <div className={styles.intro}>
          <FileUp size={21} aria-hidden="true" />
          <div>
            <strong>Word · 한글 · PDF</strong>
            <p id={id + '-formats'}>끌어놓기 · 최대 4 MB</p>
          </div>
        </div>
        <button
          type="button"
          ref={chooseButton}
          className={styles.secondary}
          disabled={disabled}
          aria-describedby={id + '-formats'}
          onClick={() => input.current?.click()}
        >
          <Upload size={15} aria-hidden="true" />
          {file ? '파일 바꾸기' : '파일 선택'}
        </button>
      </div>
      {file && (
        <div className={styles.selected}>
          <div className={styles.fileInfo}>
            <strong>{file.name}</strong>
            <span>{file.size.toLocaleString('ko-KR')}바이트</span>
          </div>
          {!preview && (
            <p>
              선택한 파일을 바로 검사하거나 먼저 본문을 미리 볼 수 있습니다.
              실행하면 파일을 WRITE CHECK 서버로 보냅니다.
              {hasDraft &&
                ' 파일 검사를 마치면 이 파일의 본문이 현재 초안을 대체합니다.'}
            </p>
          )}
          {preview && (
            <div className={styles.preview}>
              <label htmlFor={id + '-preview'}>추출한 본문 미리보기</label>
              <textarea
                id={id + '-preview'}
                readOnly
                value={preview.text}
                rows={5}
              />
              {preview.warnings.length > 0 && (
                <ul>
                  {preview.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
              {hasDraft && (
                <p>적용하면 현재 입력한 본문을 이 내용으로 교체합니다.</p>
              )}
            </div>
          )}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                reset();
                chooseButton.current?.focus();
              }}
            >
              <X size={15} aria-hidden="true" />
              취소
            </button>
            {preview ? (
              <button
                type="button"
                className={styles.primary}
                disabled={disabled}
                onClick={() => {
                  onImport({ file, ...preview });
                  reset();
                  setApplied(true);
                  chooseButton.current?.focus();
                }}
              >
                본문에 적용
              </button>
            ) : (
              <button
                type="button"
                className={styles.secondary}
                disabled={disabled || pending}
                onClick={extract}
              >
                {pending && <LoaderCircle size={16} aria-hidden="true" />}
                {pending ? '추출하는 중' : '본문 추출하기'}
              </button>
            )}
          </div>
        </div>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <span className={styles.sr} role="status">
        {pending
          ? '본문을 추출하고 있습니다.'
          : preview
            ? '본문 추출이 완료되었습니다. 미리보기를 확인해 주세요.'
            : applied
              ? '추출한 글을 본문에 적용했습니다.'
              : ''}
      </span>
    </section>
  );
}
