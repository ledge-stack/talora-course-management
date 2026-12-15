import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { rateLimit } from '@/lib/rateLimit';
import {
  buildRepInvitePath,
  createRepInviteToken,
  deriveRepInviteStatus,
  getRequestOrigin,
  hashRepInviteToken,
  REP_INVITE_DEFAULT_HOURS,
  REP_INVITE_MAX_HOURS,
  REP_INVITE_MAX_NOTE_LENGTH,
  REP_INVITE_MIN_HOURS,
} from '@/lib/rep-invites';

export const dynamic = 'force-dynamic';

function isPlatformAdmin(scope: UserScope): boolean {
  return scope.roles.some((r) => r.role === 'PLATFORM_ADMIN');
}

export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader);
    if (!isPlatformAdmin(scope)) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Platform admin role required' }, { status: 403 });
    }

    const caller = await db.user.findUnique({
      where: { id: scope.userId },
      select: { institutionId: true },
    });
    if (!caller) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404 });
    }

    const [classes, invites] = await Promise.all([
      db.classCohort.findMany({
        where: {
          OR: [
            { institutionId: caller.institutionId },
            { offerings: { some: { term: { institutionId: caller.institutionId } } } },
          ],
        },
        orderBy: [{ year: 'desc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          year: true,
          studyYear: true,
        },
      }),
      db.classRepInvite.findMany({
        where: { institutionId: caller.institutionId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          classId: true,
          note: true,
          expiresAt: true,
          claimedAt: true,
          revokedAt: true,
          createdAt: true,
          class: { select: { id: true, name: true, year: true } },
          createdBy: { select: { id: true, fullName: true } },
          claimedBy: { select: { id: true, fullName: true } },
        },
      }),
    ]);

    const now = new Date();
    const safeInvites = invites.map((invite) => ({
      id: invite.id,
      classId: invite.classId,
      className: invite.class.name,
      classYear: invite.class.year,
      note: invite.note,
      status: deriveRepInviteStatus(invite, now),
      expiresAt: invite.expiresAt.toISOString(),
      claimedAt: invite.claimedAt ? invite.claimedAt.toISOString() : null,
      revokedAt: invite.revokedAt ? invite.revokedAt.toISOString() : null,
      createdAt: invite.createdAt.toISOString(),
      createdByName: invite.createdBy?.fullName ?? null,
      claimedByName: invite.claimedBy?.fullName ?? null,
    }));

    return NextResponse.json({ data: safeInvites, classes }, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }
    logApiError('Failed to list representative invites', error, { request, module: 'AdminRepInvites', action: 'LIST' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Failed to load representative invites' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader);
    if (!isPlatformAdmin(scope)) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Platform admin role required' }, { status: 403 });
    }

    const limitResult = await rateLimit(`rep-invite-create:${scope.userId}`, 30, 15 * 60 * 1000);
    if (!limitResult.success) {
      return NextResponse.json(
        { code: 'TOO_MANY_REQUESTS', message: 'Too many invite link requests. Please wait before creating another.' },
        { status: 429 },
      );
    }

    const caller = await db.user.findUnique({
      where: { id: scope.userId },
      select: { institutionId: true },
    });
    if (!caller) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid JSON request body.' }, { status: 400 });
    }

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid invite payload.' }, { status: 400 });
    }

    const payload = body as Record<string, unknown>;
    const classId = typeof payload.classId === 'string' ? payload.classId.trim() : '';
    if (!classId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'A target class must be selected.' }, { status: 400 });
    }

    let expiresInHours = REP_INVITE_DEFAULT_HOURS;
    if (payload.expiresInHours !== undefined) {
      if (
        typeof payload.expiresInHours !== 'number' ||
        !Number.isInteger(payload.expiresInHours) ||
        payload.expiresInHours < REP_INVITE_MIN_HOURS ||
        payload.expiresInHours > REP_INVITE_MAX_HOURS
      ) {
        return NextResponse.json(
          {
            code: 'BAD_REQUEST',
            message: `Expiry must be a whole number between ${REP_INVITE_MIN_HOURS} and ${REP_INVITE_MAX_HOURS} hours.`,
          },
          { status: 400 },
        );
      }
      expiresInHours = payload.expiresInHours;
    }

    let note: string | null = null;
    if (payload.note !== undefined && payload.note !== null) {
      if (typeof payload.note !== 'string') {
        return NextResponse.json({ code: 'BAD_REQUEST', message: 'Note must be a short text label.' }, { status: 400 });
      }
      const trimmedNote = payload.note.trim();
      if (trimmedNote.length > REP_INVITE_MAX_NOTE_LENGTH) {
        return NextResponse.json(
          { code: 'BAD_REQUEST', message: `Note must be ${REP_INVITE_MAX_NOTE_LENGTH} characters or fewer.` },
          { status: 400 },
        );
      }
      note = trimmedNote.length > 0 ? trimmedNote : null;
    }

    const targetClass = await db.classCohort.findFirst({
      where: {
        id: classId,
        OR: [
          { institutionId: caller.institutionId },
          { offerings: { some: { term: { institutionId: caller.institutionId } } } },
        ],
      },
      select: { id: true, name: true, year: true },
    });

    if (!targetClass) {
      return NextResponse.json(
        { code: 'CLASS_NOT_FOUND', message: 'Selected class was not found in your institution.' },
        { status: 404 },
      );
    }

    const rawToken = createRepInviteToken();
    const tokenHash = hashRepInviteToken(rawToken);
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

    const created = await db.$transaction(async (tx) => {
      const invite = await tx.classRepInvite.create({
        data: {
          institutionId: caller.institutionId,
          classId: targetClass.id,
          tokenHash,
          note,
          createdById: scope.userId,
          expiresAt,
        },
        select: {
          id: true,
          classId: true,
          note: true,
          expiresAt: true,
          createdAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'REP_INVITE_CREATED',
          details: JSON.stringify({
            inviteId: invite.id,
            classId: targetClass.id,
            expiresAt: expiresAt.toISOString(),
          }),
        },
      });

      return invite;
    });

    const invitePath = buildRepInvitePath(rawToken);
    const inviteUrl = `${getRequestOrigin(request)}${invitePath}`;

    return NextResponse.json(
      {
        data: {
          id: created.id,
          classId: targetClass.id,
          className: targetClass.name,
          classYear: targetClass.year,
          note: created.note,
          status: 'ACTIVE' as const,
          expiresAt: created.expiresAt.toISOString(),
          createdAt: created.createdAt.toISOString(),
          invitePath,
          inviteUrl,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }
    logApiError('Failed to create representative invite', error, { request, module: 'AdminRepInvites', action: 'CREATE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Failed to create representative invite' }, { status: 500 });
  }
}
