import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { logApiError } from '@/lib/api-logging';
import { rateLimit } from '@/lib/rateLimit';
import { deriveRepInviteStatus, hashRepInviteToken } from '@/lib/rep-invites';

export const dynamic = 'force-dynamic';

const INVALID_INVITE_RESPONSE = {
  code: 'INVITE_INVALID',
  message: 'This representative invite link is invalid, expired, or has already been used.',
};

function getClientIp(request: Request): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    '127.0.0.1'
  );
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const limitResult = await rateLimit(`rep-invite-preview:${ip}`, 20, 15 * 60 * 1000);
    if (!limitResult.success) {
      return NextResponse.json(
        { code: 'TOO_MANY_REQUESTS', message: 'Too many invite checks. Try again later.' },
        { status: 429 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(INVALID_INVITE_RESPONSE, { status: 404 });
    }

    const token =
      body && typeof body === 'object' && typeof (body as Record<string, unknown>).token === 'string'
        ? ((body as Record<string, unknown>).token as string).trim()
        : '';

    if (token.length < 16) {
      return NextResponse.json(INVALID_INVITE_RESPONSE, { status: 404 });
    }

    const tokenHash = hashRepInviteToken(token);
    const invite = await db.classRepInvite.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        claimedAt: true,
        revokedAt: true,
        institution: { select: { name: true } },
        class: { select: { id: true, name: true, year: true } },
      },
    });

    if (!invite || deriveRepInviteStatus(invite) !== 'ACTIVE') {
      return NextResponse.json(INVALID_INVITE_RESPONSE, { status: 404 });
    }

    return NextResponse.json(
      {
        data: {
          institutionName: invite.institution.name,
          classId: invite.class.id,
          className: invite.class.name,
          classYear: invite.class.year,
          expiresAt: invite.expiresAt.toISOString(),
        },
      },
      { status: 200 },
    );
  } catch (error) {
    logApiError('Failed to preview representative invite', error, { request, module: 'RepInvites', action: 'PREVIEW' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Failed to inspect invite link' }, { status: 500 });
  }
}
