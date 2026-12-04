import type { Metadata } from 'next';
import AdminWorkspace from './AdminWorkspace';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '운영 관리자 | WRITE CHECK',
  robots: { index: false, follow: false },
};
export default function AdminPage() {
  return <AdminWorkspace />;
}
