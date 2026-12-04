'use client';

import Link, { useLinkStatus } from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useSplashTransition } from './SplashTransition';

function StartLabel() {
  const { pending } = useLinkStatus();
  return (
    <>
      {pending ? '검사 화면 여는 중' : '과제 검사 시작'}
      <span aria-hidden="true">
        <ArrowRight size={22} strokeWidth={2} />
      </span>
    </>
  );
}

export default function SplashStart({ className }: { className: string }) {
  const startTransition = useSplashTransition();
  return (
    <Link
      href="/advanced/"
      prefetch={false}
      scroll={false}
      onNavigate={(event) => {
        if (!startTransition()) {
          event.preventDefault();
          return;
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
      }}
      className={className}
    >
      <StartLabel />
    </Link>
  );
}
