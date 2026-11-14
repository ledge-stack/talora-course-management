import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { db } from '@talora/database';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const { id } = await params;
    if (!(await canManageOffering(scope, id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const results = await Promise.allSettled([
      db.enrollment.count({ where: { offeringId: id, status: 'PENDING' } }),
      db.groupChangeRequest.count({ where: { group: { offeringId: id }, status: 'PENDING' } }),
      db.issue.count({ where: { offeringId: id, status: { in: ['OPEN', 'TRIAGED', 'IN_PROGRESS'] } } }),
    ]);
    const result = (index: number) => results[index].status === 'fulfilled'
      ? { status: 'ready', count: (results[index] as PromiseFulfilledResult<number>).value }
      : { status: 'unavailable', count: null };
    return NextResponse.json({ data: { enrollment: result(0), groups: result(1), issues: result(2) } });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Unable to load the work queue.' }, { status: 500 });
  }
}
