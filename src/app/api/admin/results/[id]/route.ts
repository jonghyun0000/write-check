import { adminDetail } from '../../../../../server/admin.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return adminDetail(request, (await context.params).id);
}
