import { adminDashboard } from '../../../../server/admin.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  return adminDashboard(request);
}
