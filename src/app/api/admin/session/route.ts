import { adminLogin, adminLogout } from '../../../../server/admin.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function POST(request: Request) {
  return adminLogin(request);
}
export function DELETE(request: Request) {
  return adminLogout(request);
}
