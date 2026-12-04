import type { Metadata } from 'next';
import Workspace from '../../components/Workspace';

export const metadata: Metadata = {
  title: 'GPT 고급 분석 | WRITE CHECK',
  description:
    '한국어 과제를 무료로 점검하고, 보낼 문장을 확인한 뒤 GPT의 심화 설명을 요청하세요.',
};

export default function AdvancedPage() {
  return <Workspace mode="advanced" />;
}
