'use client';

import { useRef, useState } from 'react';
import { BookOpen, FilePenLine } from 'lucide-react';
import ReferenceComparison from '../../components/ReferenceComparison';
import { useWorkspaceSession } from '../../components/WorkspaceSession';
import { countCharacters } from '../../lib/analysis';
import { REFERENCE_MAX_CHARS } from '../../lib/referenceCompare';
import styles from './compare.module.css';

const exampleDraft =
  '도서관 좌석 이용을 관찰했다. 점심시간에는 창가 좌석부터 빠르게 채워졌다. 다음 조사에서는 햇빛과 좌석 선택의 관계를 살펴볼 생각이다.';
const exampleReference =
  '열람실 관찰 기록\n점심시간에는 창가 좌석부터 빠르게 채워졌다. 오후에는 안쪽 책상에도 학생들이 자리를 잡았다.';

export default function PrivateComparison() {
  const { text: workspaceDraft } = useWorkspaceSession();
  const [draft, setDraft] = useState('');
  const [reference, setReference] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const [rejected, setRejected] = useState(false);
  const length = countCharacters(draft);
  const limit = REFERENCE_MAX_CHARS.toLocaleString('ko-KR');

  function editPassage(start: number, end: number) {
    const area = input.current;
    if (!area) return;
    area.focus({ preventScroll: true });
    area.setSelectionRange(start, end);
    area.scrollIntoView({ block: 'center', behavior: 'instant' });
  }

  return (
    <div className={styles.workbench}>
      <section className={styles.sheet} aria-labelledby="draft-label">
        <div className={styles.sheetHeader}>
          <h2>
            <FilePenLine size={19} aria-hidden="true" />
            <label id="draft-label" htmlFor="private-draft">
              내 과제 본문
            </label>
          </h2>
          {!draft && workspaceDraft && (
            <button
              type="button"
              className={styles.example}
              onClick={() => {
                if (
                  workspaceDraft.length > REFERENCE_MAX_CHARS * 2 ||
                  countCharacters(workspaceDraft) > REFERENCE_MAX_CHARS
                ) {
                  setRejected(true);
                  input.current?.focus();
                  return;
                }
                setRejected(false);
                setDraft(workspaceDraft);
                input.current?.focus();
              }}
            >
              검사 화면의 과제 복사
            </button>
          )}
          {!draft && !reference && !workspaceDraft && (
            <button
              type="button"
              className={styles.example}
              onClick={() => {
                setRejected(false);
                setDraft(exampleDraft);
                setReference(exampleReference);
                input.current?.focus();
              }}
            >
              <BookOpen size={16} aria-hidden="true" /> 예시로 체험
            </button>
          )}
        </div>
        <textarea
          id="private-draft"
          ref={input}
          value={draft}
          onChange={(event) => {
            const next = event.target.value;
            // Even supplementary characters fit within two UTF-16 units per code point.
            if (next.length > REFERENCE_MAX_CHARS * 2) {
              setRejected(true);
              return;
            }
            setRejected(false);
            setDraft(next);
          }}
          placeholder="내가 쓴 과제 본문을 붙여넣으세요."
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          aria-describedby="private-draft-size"
          aria-invalid={length > REFERENCE_MAX_CHARS}
        />
        {rejected && (
          <p role="alert" className={styles.pasteError}>
            한 번에 입력할 수 있는 분량을 넘었습니다. {limit}자 이내로 나누어
            붙여넣으세요.
          </p>
        )}
        <p id="private-draft-size" className={styles.count}>
          {length > REFERENCE_MAX_CHARS
            ? limit + '자 이내로 줄여 주세요.'
            : length.toLocaleString('ko-KR') + ' / ' + limit + '자'}
        </p>
      </section>
      <ReferenceComparison
        draft={draft}
        reference={reference}
        onReferenceChange={setReference}
        onEditPassage={editPassage}
        onInvalidDraft={() => input.current?.focus()}
        standalone
      />
    </div>
  );
}
