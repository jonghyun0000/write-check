import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { WorkspaceSession } from '../components/WorkspaceSession';
import './globals.css';

export const metadata: Metadata = {
  title: 'WRITE CHECK | 무료 과제 문장 점검',
  description:
    '한국어 과제를 무료로 점검하세요. 문장별 표현과 출처, 모델이 AI 생성으로 분류한 글자의 비율과 분석 범위를 확인할 수 있습니다. Word·한글·PDF 파일을 지원합니다.',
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
        <WorkspaceSession>{children}</WorkspaceSession>
      </body>
    </html>
  );
}
