import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'WRITE CHECK | 무료 과제 문장 점검',
  description:
    '과제를 붙여 넣고 반복 표현, 문장 길이, 출처를 확인하세요. 회원가입 없이 내 기기에서 바로 점검합니다.',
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
    description: '제출 전, 내 글을 문장별로 확인하세요.',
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
          문장 점검을 사용하려면 브라우저에서 자바스크립트를 켜 주세요. 분석은
          내 기기에서 실행합니다.
        </noscript>
        {children}
      </body>
    </html>
  );
}
