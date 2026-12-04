import { getAdvanced, postAdvanced } from '../../../server/advanced.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 45;

export function GET() {
  return getAdvanced();
}

export async function POST(request: Request) {
  return postAdvanced(request);
}
