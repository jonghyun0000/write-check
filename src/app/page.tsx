import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import SplashStart from '../components/SplashStart';
import { ArrowUpRight, CircleHelp, FileText, Plus } from 'lucide-react';
import styles from './splash.module.css';

export const metadata: Metadata = {
  title: 'WRITE CHECK | 과제 제출 전, 마지막 체크',
  description:
    '한국어 과제의 AI 사용률 추정치와 문장별 수정 제안을 무료로 확인하세요. 가입 없이 본문을 붙여넣거나 Word·한글·PDF를 올릴 수 있습니다.',
  alternates: { canonical: 'https://write-check-campus.vercel.app/' },
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    title: 'WRITE CHECK | 과제 제출 전, 마지막 체크',
    description: '과제의 AI 사용률 추정치와 문장별 수정 제안을 확인하세요.',
    images: [
      {
        url: 'https://write-check-campus.vercel.app/splash/proof-sheet.webp',
        width: 1440,
        height: 1080,
        alt: '원고 위에 놓인 파란 체크 리본',
      },
    ],
  },
};

export const viewport: Viewport = { themeColor: '#f7f7f1' };

export default function Home() {
  return (
    <main className={styles.splash}>
      <div className={styles.cover}>
        <header className={styles.masthead}>
          <div className={styles.brand} aria-label="WRITE CHECK">
            <img src="/mark.svg" height="34" width="34" alt="" />
            <span>
              WRITE <b>CHECK</b>
            </span>
          </div>
          <span className={styles.free}>가입 없이 무료</span>
        </header>

        <section className={styles.hero} aria-labelledby="cover-title">
          <div className={styles.copy}>
            <p className={styles.category}>한국어 과제 점검</p>
            <h1 id="cover-title">
              제출 전,
              <br />
              <em>마지막 체크.</em>
            </h1>
            <p className={styles.intro}>
              내 글의 AI 사용률을 추정하고,
              <br />
              다듬으면 좋을 문장을 찾아보세요.
            </p>
            <SplashStart className={styles.start} />
          </div>
          <div className={styles.visual} aria-hidden="true">
            <picture>
              <source
                media="(max-width: 650px)"
                srcSet="/splash/proof-sheet-mobile.webp"
              />
              <img
                src="/splash/proof-sheet.webp"
                srcSet="/splash/proof-sheet-mobile.webp 720w, /splash/proof-sheet.webp 1440w"
                sizes="(min-width: 1670px) 835px, 51vw"
                alt=""
                width="1440"
                height="1080"
                fetchPriority="high"
              />
            </picture>
            <i className={styles.viewfinder} />
            <i className={styles.scan} />
          </div>
        </section>

        <footer className={styles.footer}>
          <div className={styles.formats}>
            <span>
              <FileText size={17} aria-hidden="true" /> 지원 파일
            </span>
            <strong>
              Word <i>·</i> 한글 <i>·</i> PDF
            </strong>
          </div>
          <Link href="/compare/" className={styles.compareLink}>
            과제와 참고자료 대조 <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
          <details className={styles.note}>
            <summary>
              <CircleHelp size={16} aria-hidden="true" /> AI 사용률이란?{' '}
              <Plus size={13} aria-hidden="true" />
            </summary>
            <p>
              분석한 글자 중 모델이 AI 생성 특징으로 분류한 구간의 비율입니다.
              실제 AI 사용 여부나 표절을 확정할 수는 없습니다.
            </p>
          </details>
        </footer>
      </div>
    </main>
  );
}
