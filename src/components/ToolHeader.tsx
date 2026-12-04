import Link from 'next/link';
import type { ReactNode } from 'react';

const routes = [
  { id: 'advanced', label: 'GPT 고급 분석' },
  { id: 'basic', label: '기본 점검' },
  { id: 'compare', label: '자료 대조' },
] as const;

export default function ToolHeader({
  current,
  children,
}: {
  current: (typeof routes)[number]['id'];
  children?: ReactNode;
}) {
  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Link className="brand-link" href="/" aria-label="WRITE CHECK 홈">
          <span className="wordmark">
            <img alt="" src="/mark.svg" width="33" height="33" />
            <b>
              WRITE<span>CHECK</span>
            </b>
          </span>
        </Link>
        <nav aria-label="주 메뉴">
          {routes.map(({ id, label }) => (
            <Link
              key={id}
              href={'/' + id + '/'}
              scroll={id === 'compare' || current === 'compare'}
              className={id === current ? 'nav-selected' : undefined}
              aria-current={id === current ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </header>
  );
}
