import type { Metadata } from 'next';
import Workspace from '../../components/Workspace';

export const metadata: Metadata = {
  title: 'GPT 고급 분석 | WRITE CHECK',
  description:
    '한국어 과제의 문장별 표현과 AI 생성 특징 추정 결과를 확인하세요. 보낼 구간을 확인한 뒤 GPT의 심화 설명을 별도로 요청할 수 있습니다.',
};

export default function AdvancedPage() {
  return <Workspace mode="advanced" />;
}
