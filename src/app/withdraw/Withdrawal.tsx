'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import styles from './withdraw.module.css';

export default function Withdrawal() {
  const [token, setToken] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token.trim())) {
      setMessage('결과를 보관할 때 받은 삭제 코드 43자를 확인해 주세요.');
      return;
    }
    setPending(true);
    setMessage('');
    try {
      const r = await fetch('/api/collection/delete/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.trim() }),
        cache: 'no-store',
      });
      const result = await r.json();
      if (!r.ok || result.deleted !== true) throw Error();
      setToken('');
      setMessage(
        '처리가 끝났습니다. 이 코드에 해당하는 보관 결과가 있으면 삭제했습니다.',
      );
    } catch {
      setMessage(
        '삭제를 확인할 수 없습니다. 코드를 보관하고 잠시 후 다시 시도해 주세요.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <main className={styles.main}>
      <Link href="/">← WRITE CHECK</Link>
      <h1>보관한 결과 삭제</h1>
      <p>
        삭제 코드를 입력하면 보관된 과제 원문과 점검 결과가 삭제됩니다. 삭제는
        되돌릴 수 없습니다.
      </p>
      <form onSubmit={submit}>
        <label htmlFor="withdraw-code">삭제 코드</label>
        <input
          id="withdraw-code"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          required
          disabled={pending}
        />
        <button disabled={pending}>
          {pending ? '삭제 중' : '보관 결과 삭제'}
        </button>
      </form>
      <p role="status">{message}</p>
    </main>
  );
}
