import type { Metadata } from 'next';
import Withdrawal from './Withdrawal';
export const metadata: Metadata = {
  title: '보관한 결과 삭제 | WRITE CHECK',
  robots: { index: false },
};
export default function Page() {
  return <Withdrawal />;
}
