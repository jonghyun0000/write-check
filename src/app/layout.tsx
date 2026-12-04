import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { WorkspaceSession } from '../components/WorkspaceSession';
import SplashTransition from '../components/SplashTransition';
import './globals.css';

export const metadata: Metadata = {
  title: 'WRITE CHECK | 무료 과제 문장 점검',
  description:
    '과제를 붙여 넣거나 Word·한글·PDF 파일을 올려 무료 GPT 고급 분석을 받으세요. 문장별 수정 제안과 AI 사용률 추정치를 확인할 수 있고, GPT 연결이 어려우면 기본 점검으로 자동 전환됩니다.',
  applicationName: 'WRITE CHECK',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/mark.svg', type: 'image/svg+xml' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  appleWebApp: {
    capable: true,
    title: 'WRITE CHECK',
    statusBarStyle: 'default',
  },
  openGraph: {
    title: 'WRITE CHECK | 무료 과제 문장 점검',
    description: '제출 전, 한국어 과제의 문장별 표현과 AI 생성 특징 추정 결과를 확인하세요.',
    locale: 'ko_KR',
    type: 'website',
  },
};
export const viewport: Viewport = {
  themeColor: '#ffffff',
  colorScheme: 'light',
  width: 'device-width',
  initialScale: 1,
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <noscript>
          문장 점검을 사용하려면 브라우저에서 자바스크립트를 켜 주세요.
        </noscript>
        <SplashTransition>
          <WorkspaceSession>{children}</WorkspaceSession>
        </SplashTransition>
      </body>
    </html>
  );
}
