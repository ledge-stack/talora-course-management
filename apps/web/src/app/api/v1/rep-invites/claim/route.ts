import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { rateLimit } from '@/lib/rateLimit';
import { deriveRepInviteStatus, hashRepInviteToken } from '@/lib/rep-invites';

export const dynamic = 'force-dynamic';

class InviteUnavailableError extends Error {}

function getClientIp(request: Request): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    '127.0.0.1'
  );
}

function isRetryConflictError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2034'
  );
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader);
    const ip = getClientIp(request);

    const [userLimit, ipLimit] = await Promise.all([
      rateLimit(`rep-invite-claim:${scope.userId}`, 10, 15 * 60 * 1000),
      rateLimit(`rep-invite-claim-ip:${ip}`, 20, 15 * 60 * 1000),
    ]);

    if (!userLimit.success || !ipLimit.success) {
      return NextResponse.json(
        { code: 'TOO_MANY_REQUESTS', message: 'Too many invite claim attempts. Try again later.' },
        { status: 429 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid JSON request body.' }, { status: 400 });
    }

    const token =
      body && typeof body === 'object' && typeof (body as Record<string, unknown>).token === 'string'
        ? ((body as Record<string, unknown>).token as string).trim()
        : '';

    if (token.length < 16) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'A valid invite token is required.' }, { status: 400 });
    }

    const tokenHash = hashRepInviteToken(token);
    const invite = await db.classRepInvite.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        institutionId: true,
        classId: true,
        expiresAt: true,
        claimedAt: true,
        revokedAt: true,
        class: { select: { id: true, name: true, year: true } },
      },
    });

    if (!invite || deriveRepInviteStatus(invite) !== 'ACTIVE') {
      return NextResponse.json(
        {
          code: 'INVITE_INVALID',
          message: 'This representative invite link is invalid, expired, or has already been used.',
        },
        { status: 404 },
      );
    }

    const claimant = await db.user.findUnique({
      where: { id: scope.userId },
      select: {
        id: true,
        institutionId: true,
        isActive: true,
        phoneVerifiedAt: true,
        schoolEmailVerifiedAt: true,
        roles: { select: { role: true, classId: true } },
      },
    });

    if (!claimant || !claimant.isActive) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }

    if (claimant.institutionId !== invite.institutionId) {
      return NextResponse.json(
        { code: 'INSTITUTION_MISMATCH', message: 'This invite belongs to a different institution.' },
        { status: 403 },
      );
    }

    const alreadyClassRep = claimant.roles.some(
      (r) => r.role === 'CLASS_REPRESENTATIVE' && r.classId === invite.classId,
    );
    if (alreadyClassRep) {
      return NextResponse.json(
        {
          code: 'ALREADY_CLASS_REP',
          message: 'You already hold the Class Representative role for this class.',
          classId: invite.classId,
        },
        { status: 409 },
      );
    }

    const hasPhone = Boolean(claimant.phoneVerifiedAt);
    const hasSchoolEmail = Boolean(claimant.schoolEmailVerifiedAt);
    if (!hasPhone || !hasSchoolEmail) {
      return NextResponse.json(
        {
          code: 'VERIFICATION_REQUIRED',
          message: 'Verify your phone number and school webmail before accepting a Class Representative invite.',
          missing: {
            phone: !hasPhone,
            schoolEmail: !hasSchoolEmail,
          },
        },
        { status: 403 },
      );
    }

    await db.$transaction(
      async (tx) => {
        const now = new Date();
        const claimed = await tx.classRepInvite.updateMany({
          where: {
            id: invite.id,
            claimedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: {
            claimedAt: now,
            claimedById: claimant.id,
          },
        });

        if (claimed.count !== 1) {
          throw new InviteUnavailableError();
        }

        const existingRoles = await tx.userRole.findMany({
          where: { userId: claimant.id },
          select: { role: true, classId: true },
        });

        if (!existingRoles.some((r) => r.role === 'STUDENT')) {
          await tx.userRole.create({
            data: {
              userId: claimant.id,
              role: 'STUDENT',
              classId: null,
            },
          });
        }

        if (!existingRoles.some((r) => r.role === 'CLASS_REPRESENTATIVE' && r.classId === invite.classId)) {
          await tx.userRole.create({
            data: {
              userId: claimant.id,
              role: 'CLASS_REPRESENTATIVE',
              classId: invite.classId,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            userId: claimant.id,
            action: 'REP_INVITE_CLAIMED',
            details: JSON.stringify({
              inviteId: invite.id,
              classId: invite.classId,
            }),
          },
        });
      },
      { isolationLevel: 'Serializable' },
    );

    return NextResponse.json(
      {
        success: true,
        classId: invite.classId,
        className: invite.class.name,
        redirectTo: '/class-rep',
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }
    if (error instanceof InviteUnavailableError || isRetryConflictError(error)) {
      return NextResponse.json(
        { code: 'INVITE_UNAVAILABLE', message: 'This invite link has already been used or revoked.' },
        { status: 409 },
      );
    }
    logApiError('Failed to claim representative invite', error, { request, module: 'RepInvites', action: 'CLAIM' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Failed to claim representative invite' }, { status: 500 });
  }
}
