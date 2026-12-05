'use client';
import { useEffect, useRef } from 'react';
import { BookOpenText, ShieldCheck, X } from 'lucide-react';

export type HelpMode = 'guide' | 'privacy' | 'replace' | 'clear';
const rules = [
  [
    'GPT 고급 분석과 기본 점검',
    'GPT 분석에 동의하면 문장별 수정 제안을 받습니다. 개선 문장이 있으면 원문과 비교해 원하는 제안만 반영하고 수정본을 내려받을 수 있습니다. 검사 중에는 현재 단계와 경과 시간을 확인하고 취소할 수 있습니다. GPT 연결이나 무료 한도 문제로 설명을 받을 수 없으면 같은 원문으로 기본 점검 결과를 보여줍니다. 처음부터 기본 점검을 선택할 수도 있습니다.',
  ],
  [
    '표현 반복',
    '여러 문장에 같은 구절이 반복되거나 가까운 문장의 끝 표현이 같은지 살핍니다. 전공 용어처럼 필요한 반복은 그대로 두어도 됩니다.',
  ],
  [
    '출처와 근거',
    '비율이나 큰 규모의 주장이 나오면 해당 구절의 인용과 바로 뒤에 적힌 출처를 살핍니다. 실험 설정값도 문맥에 따라 구분합니다. 연결된 자료의 내용과 인용 방식은 직접 확인하세요.',
  ],
  [
    '문장 길이와 흐름',
    '문장이 길거나 연결 표현이 반복되는 대목을 표시합니다. 문장을 선택하면 실제 구절과 다시 읽을 때의 질문을 볼 수 있습니다.',
  ],
  [
    '제외 범위와 결과',
    '인용문, 참고문헌, 표지, 목차를 따로 설정할 수 있습니다. 자동으로 제외된 문단은 결과에서 다시 포함할 수 있습니다. 표시된 문장 수는 글을 다듬기 위한 참고 정보입니다.',
  ],
  [
    'AI 사용률 추정',
    '서버에서 한국어 분류 모델이 분석 가능한 구간을 읽습니다. AI 생성으로 분류된 구간의 글자 수를 분석한 글자 수로 나누며, 공백은 세지 않습니다. 짧거나 한국어가 적은 글은 결과가 나오지 않을 수 있고, 긴 글은 일부만 분석합니다. 글의 특징만으로 실제 AI 사용 여부나 기여도, 표절 여부를 판단할 수 없습니다.',
  ],
];
const privacy = [
  [
    '과제 원문',
    '글을 입력하는 동안에는 이 탭에서만 다룹니다. 분석을 시작하거나 결과의 검사 조건을 바꾸면 전체 원문과 설정을 WRITE CHECK의 Vercel 서버로 보내 한국어 표현을 분석하고 AI 생성 특징을 추정합니다. 분류 모델은 같은 서버에서 실행합니다.',
  ],
  [
    '파일 가져오기',
    '파일을 고른 뒤 검사 버튼을 누르면 Vercel 서버가 문서를 읽어 바로 점검합니다. 본문 추출하기를 눌러 미리 확인할 수도 있습니다. 원본 서식으로 다운로드할 때는 원본 파일과 수정 본문을 서버로 보내 사본을 만듭니다. DOCX·HWPX는 서식을 살린 사본을, 모든 지원 형식은 수정 본문을 담은 Word 파일을 받을 수 있습니다.',
  ],
  [
    'GPT 고급 분석',
    'GPT 분석에 동의하고 실행하면 문장 구간·문장 ID·문서 유형을 미국 OpenAI에 보냅니다. 전송 범위는 제외 설정을 적용한 앞쪽 최대 12문장, 총 4,800자입니다. 요청과 응답은 악용 모니터링을 위해 기본 최대 30일간 보관될 수 있습니다. 기본 점검만 선택하면 과제는 WRITE CHECK 서버에서 처리됩니다.',
  ],
  [
    '이용 통계',
    '실행한 검사의 분야, 목적, 문서 유형, 입력 방식, 점검 신호와 GPT 완료·자동 전환 사유를 집계합니다. 이 통계에는 본문, 파일명, 학번, 이름, IP가 들어가지 않습니다. 같은 사람이 여러 번 점검할 수 있어 검사 건수는 이용자 수와 다릅니다.',
  ],
  [
    '선택한 결과 보관',
    '서비스 개선을 위한 보관에 별도로 동의하면 WRITE CHECK 관리자에게 전체 원문과 문장별 결과, AI 사용률 추정 결과가 공개되며, GPT 점검은 설명도 포함합니다. 파일 자체는 보관하지 않습니다. 저장된 결과는 30일이 지나면 만료되며, 삭제 코드로 먼저 지울 수 있습니다. 관리자가 보관된 결과를 열면 검사 식별자와 열람 시각만 별도로 30일간 기록합니다. 직접 저장한 PDF는 기기에 남습니다.',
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
          {mode === 'privacy' && (
            <p>
              <a href="/withdraw/" target="_blank" rel="noopener noreferrer">
                삭제 코드로 보관 결과 지우기 (새 창)
              </a>
            </p>
          )}
          <button className="solid-button" onClick={onClose}>
            확인
          </button>
        </>
      )}
    </dialog>
  );
}
