import type { Metadata } from 'next';
import Workspace from '../../components/Workspace';

export const metadata: Metadata = {
  title: '기본 점검 | WRITE CHECK',
  description:
    'WRITE CHECK 서버에서 한국어 과제의 문장별 표현과 AI 사용률 추정 결과를 확인하세요.',
};

export default function BasicPage() {
  return <Workspace mode="basic" />;
}
