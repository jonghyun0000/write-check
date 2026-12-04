'use client';
import { useEffect, useRef } from 'react';
import { BookOpenText, ShieldCheck, X } from 'lucide-react';

export type HelpMode = 'guide' | 'privacy' | 'replace' | 'clear';
const rules = [
  [
    '표현 반복',
    '여러 문장에 같은 구절이 반복되거나 가까운 문장의 끝 표현이 같은지 살핍니다. 전공 용어처럼 필요한 반복은 그대로 두어도 됩니다.',
  ],
  [
    '출처와 근거',
    '통계나 수치가 있는 문장 안에서 출처 표식을 찾습니다. 연결된 자료의 내용과 인용 방식은 직접 확인하세요.',
  ],
  [
    '문장 길이와 흐름',
    '문장이 길거나 연결 표현이 반복되는 대목을 표시합니다. 문장을 선택하면 실제 구절과 다시 읽을 때의 질문을 볼 수 있습니다.',
  ],
  [
    '제외 범위와 결과',
    '인용문, 참고문헌, 표지, 목차를 따로 설정할 수 있습니다. 자동으로 제외된 문단은 결과에서 다시 포함할 수 있습니다. 표시된 문장 수는 글을 다듬기 위한 참고 정보입니다. 작성 주체나 AI 작성률은 판정하지 않습니다.',
  ],
];
const privacy = [
  [
    '과제 원문',
    '기본 점검은 브라우저 안에서 실행합니다. 입력 내용과 점검 결과를 서버, 외부 AI, 분석 도구로 전송하지 않습니다.',
  ],
  [
    '저장과 삭제',
    '원문과 직전 결과는 현재 탭의 메모리에만 보관합니다. 모두 지우거나 페이지를 새로고침하면 사라집니다. PDF를 직접 저장하면 그 파일은 기기에 남습니다.',
  ],
  [
    '접속 정보',
    '화면과 앱 파일은 Vercel에서 내려받습니다. 서비스 제공 중 호스팅 사업자가 IP 등 접속 정보를 처리할 수 있습니다.',
  ],
];
export default function HelpDialog({
  mode,
  onClose,
  onConfirm,
}: {
  mode: HelpMode;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  const confirm = mode === 'replace' || mode === 'clear';
  const title =
    mode === 'guide'
      ? '문장 점검 기준'
      : mode === 'privacy'
        ? '원문 처리 안내'
        : mode === 'replace'
          ? '예시 과제를 불러올까요?'
          : '원문과 결과를 모두 지울까요?';
  return (
    <dialog
      ref={ref}
      className="wc-dialog"
      aria-labelledby="dialog-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <div className="dialog-head">
        <span className="dialog-symbol">
          {mode === 'privacy' ? (
            <ShieldCheck size={22} />
          ) : (
            <BookOpenText size={22} />
          )}
        </span>
        <button className="icon-button" aria-label="닫기" onClick={onClose}>
          <X size={21} />
        </button>
      </div>
      <h2 id="dialog-title">{title}</h2>
      {confirm ? (
        <>
          <p>
            {mode === 'replace'
              ? '입력한 글과 이 탭의 점검 결과를 예시 과제로 교체합니다.'
              : '현재 탭의 입력 내용과 수정 전후 결과가 삭제됩니다.'}
          </p>
          <div className="dialog-actions">
            <button className="quiet-button" onClick={onClose} autoFocus>
              취소
            </button>
            <button className="solid-button" onClick={onConfirm}>
              {mode === 'replace' ? '예시로 교체' : '모두 지우기'}
            </button>
          </div>
        </>
      ) : (
        <>
          <dl className="help-list">
            {(mode === 'guide' ? rules : privacy).map(([name, body]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{body}</dd>
              </div>
            ))}
          </dl>
          <button className="solid-button" onClick={onClose}>
            확인
          </button>
        </>
      )}
    </dialog>
  );
}
