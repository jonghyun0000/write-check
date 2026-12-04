import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { WorkspaceSession } from '../components/WorkspaceSession';
import './globals.css';

export const metadata: Metadata = {
  title: 'WRITE CHECK | 무료 과제 문장 점검',
  description:
    '과제를 붙여 넣거나 Word·한글·PDF 파일에서 본문을 가져오세요. 회원가입 없이 문장별 근거를 확인하고, 원하면 GPT 심화 설명을 받을 수 있습니다.',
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
          문장 점검을 사용하려면 브라우저에서 자바스크립트를 켜 주세요.
        </noscript>
        <WorkspaceSession>{children}</WorkspaceSession>
      </body>
    </html>
  );
}
