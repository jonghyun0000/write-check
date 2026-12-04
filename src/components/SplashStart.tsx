'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

export default function SplashStart({ className }: { className: string }) {
  return (
    <Link
      href="/advanced/"
      prefetch={false}
      scroll={false}
      onNavigate={() => window.scrollTo({ top: 0, behavior: 'instant' })}
      className={className}
    >
      과제 검사 시작
      <span aria-hidden="true">
        <ArrowRight size={22} strokeWidth={2} />
      </span>
    </Link>
  );
}
