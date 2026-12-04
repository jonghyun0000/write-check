import type { Metadata } from 'next';
import Workspace from '../../components/Workspace';

export const metadata: Metadata = {
  title: 'GPT 고급 분석 | WRITE CHECK',
  description:
    'GPT로 한국어 과제의 문장별 수정 제안과 AI 사용률 추정 결과를 확인하세요. GPT를 사용할 수 없으면 기본 점검 결과가 열립니다.',
  alternates: { canonical: 'https://write-check-campus.vercel.app/advanced/' },
};

export default function AdvancedPage() {
  return <Workspace mode="advanced" />;
}
