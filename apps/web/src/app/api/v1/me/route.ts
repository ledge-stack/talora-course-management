import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';


export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'No user scope found' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const user = await db.user.findUnique({
      where: { id: scope.userId },
      include: {
        roles: true,
      },
    });

    if (!user) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404 });
    }

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        studentNumber: user.studentNumber,
        registrationNumber: user.registrationNumber,
        phoneNumber: user.phoneNumber,
        phoneVerified: !!user.phoneVerifiedAt,
        schoolEmail: user.schoolEmail,
        schoolEmailVerified: !!user.schoolEmailVerifiedAt,
        verification: {
          phone: user.phoneVerifiedAt ? 'verified' : 'pending',
          signInEmail: user.isEmailVerified ? 'verified' : 'pending',
          schoolEmail: !user.schoolEmail ? 'not_provided' : user.schoolEmailVerifiedAt ? 'verified' : 'pending',
          identifiers: {
            studentNumberProvided: !!user.studentNumber,
            registrationNumberProvided: !!user.registrationNumber,
            source: 'student_provided',
          },
        },
        roles: scope.roles,
      },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching current user profile', error, { request, module: 'Users', action: 'ME' });
    return NextResponse.json(
      { code: 'INTERNAL_ERROR', message: 'Failed to fetch profile' },
      { status: 500 }
    );
  }
}
