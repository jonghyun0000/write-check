'use client';
import { useId, useState } from 'react';
import Link from 'next/link';
import type { CollectionReceipt } from '../lib/collection-ui';
import styles from './CollectionControls.module.css';

export function ArchiveChoice({
  checked,
  onChange,
  disabled,
  advanced = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  advanced?: boolean;
}) {
  const id = useId();
  return (
    <div className={styles.choice}>
      <label>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-describedby={id}
          onChange={(e) => onChange(e.target.checked)}
        />
        <strong>
          이번 점검 결과의 보관에 동의합니다 <small>(선택)</small>
        </strong>
      </label>
      <p id={id}>
        서비스 개선을 위해 운영자가 과제 원문, 문장별 결과, AI 사용률 추정
        결과를 열람할 수 있습니다.{' '}
        {advanced && 'GPT 분석이 완료되면 해당 설명도 함께 보관합니다. '}
        보관 기간은 30일이며, 발급되는 삭제 코드로 먼저 지울 수 있습니다.
      </p>
    </div>
  );
}

export function ReceiptPanel({
  receipt,
}: {
  receipt?: CollectionReceipt | null;
}) {
  const [copied, setCopied] = useState(false);
  if (!receipt || receipt.retention === 'not_requested') return null;
  const token = receipt.deletionToken;
  const uncertain = receipt.retention === 'unavailable';
  if (uncertain && !token)
    return (
      <p className={styles.receipt} role="status">
        검사는 완료했습니다. 서버에서 결과 보관을 확인하지 못했습니다.
      </p>
    );
  return (
    <section
      className={styles.receipt}
      aria-label={uncertain ? '결과 보관 상태' : '보관된 결과'}
    >
      <strong>
        {uncertain
          ? '결과 보관 여부를 확인할 수 없습니다.'
          : '결과를 보관했습니다.'}
      </strong>
      {uncertain && (
        <p>
          서버에 결과가 도착했을 수 있습니다. 아래 코드를 보관하면 저장된 결과를
          삭제할 수 있습니다.
        </p>
      )}
      {!uncertain && receipt.expiresAt && (
        <span>
          {' '}
          삭제 예정일{' '}
          {new Date(receipt.expiresAt).toLocaleDateString('ko-KR', {
            timeZone: 'Asia/Seoul',
          })}
        </span>
      )}
      {token && (
        <>
          <p>
            이 화면을 떠나기 전에 삭제 코드를 본인만 볼 수 있는 곳에 복사해
            두세요.
          </p>
          <div>
            <input
              aria-label="결과 삭제 코드"
              readOnly
              value={token}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              onClick={async (e) => {
                const field = e.currentTarget
                  .previousElementSibling as HTMLInputElement;
                try {
                  await navigator.clipboard.writeText(token);
                  setCopied(true);
                } catch {
                  field.focus();
                  field.select();
                }
              }}
            >
              {copied ? '복사됨' : '코드 복사'}
            </button>
          </div>
        </>
      )}
      <Link href="/withdraw/" target="_blank" rel="noopener noreferrer">
        보관한 결과 삭제하기 (새 창)
      </Link>
    </section>
  );
}
