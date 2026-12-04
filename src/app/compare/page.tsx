import type { Metadata } from 'next';
import ToolHeader from '../../components/ToolHeader';
import PrivateComparison from './PrivateComparison';
import styles from './compare.module.css';

export const metadata: Metadata = {
  title: '과제와 참고자료 대조 | WRITE CHECK',
  description:
    '과제와 강의자료에서 같은 구절을 찾아 양쪽 원문과 대조하세요. 가입 없이 무료이며 입력한 두 글은 브라우저 안에서 처리합니다.',
  alternates: { canonical: 'https://write-check-campus.vercel.app/compare/' },
};

export default function ComparePage() {
  return (
    <>
      <a className="skip-link" href="#comparison">
        자료 대조로 건너뛰기
      </a>
      <ToolHeader current="compare" />
      <main id="comparison" className={'wrap stage ' + styles.stage}>
        <header className={'hero ' + styles.hero}>
          <p className="hero-context">가입 없이 무료 · 기기 안에서 대조</p>
          <h1>
            과제와 <em>참고자료 대조</em>
          </h1>
          <p className="hero-description">
            내 과제와 강의자료에서 같은 구절을 찾아 인용 표시를 확인하세요.
            입력한 두 글은 이 화면에서만 사용하며, 새로고침하면 지워집니다.
          </p>
        </header>
        <PrivateComparison />
      </main>
    </>
  );
}
