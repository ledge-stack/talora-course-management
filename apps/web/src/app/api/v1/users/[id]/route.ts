import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { sendEmail } from '@/lib/email';
import { cookies } from 'next/headers';
import { verifyFirebaseToken } from '@/lib/firebase-admin';
import { POLICY_VERSION } from '@/lib/policy';

export const dynamic = 'force-dynamic';


export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    
    // We don't check for specific roles here, because any user should be able to edit their own profile
    // But we should verify the user is editing their own ID
    const scope = await loadCurrentScope(scopeHeader);
    
    // Check if caller is platform admin
    const caller = await db.user.findUnique({
      where: { id: scope.userId },
      include: { roles: true }
    });
    const isPlatformAdmin = caller?.roles.some(r => r.role === 'PLATFORM_ADMIN');

    if (scope.userId !== (await params).id && !isPlatformAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const { fullName, email, studentNumber, registrationNumber, phoneNumber, acceptedTerms, isActive, firebaseIdToken } = body;
    if (phoneNumber !== undefined && (typeof phoneNumber !== 'string' || phoneNumber.trim().length < 7)) {
      return NextResponse.json({ error: 'A valid phone number is required.' }, { status: 400 });
    }

    const currentUser = await db.user.findUnique({ where: { id: (await params).id } });
    
    if (!currentUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    if (currentUser.institutionId !== caller?.institutionId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (typeof email === 'string' && email.trim().toLowerCase() !== currentUser.email.toLowerCase()) {
      return NextResponse.json({
        code: 'EMAIL_CHANGE_REQUIRES_VERIFICATION',
        error: 'Email changes must be verified from the account profile.',
      }, { status: 409 });
    }
    const requestedStudentNumber = typeof studentNumber === 'string' ? studentNumber.trim() : studentNumber;
    const requestedRegistrationNumber = typeof registrationNumber === 'string' ? registrationNumber.trim().toUpperCase() : registrationNumber;
    if ((studentNumber !== undefined && (typeof studentNumber !== 'string' || !requestedStudentNumber)) ||
      (registrationNumber !== undefined && (typeof registrationNumber !== 'string' || !requestedRegistrationNumber))) {
      return NextResponse.json({ error: 'Student and registration numbers cannot be blank.' }, { status: 400 });
    }

    const changedStudentNumber = requestedStudentNumber !== undefined && requestedStudentNumber !== currentUser.studentNumber;
    const changedRegistrationNumber = requestedRegistrationNumber !== undefined && requestedRegistrationNumber !== currentUser.registrationNumber;
    if (changedStudentNumber || changedRegistrationNumber) {
      const collision = await db.user.findFirst({
        where: {
          institutionId: currentUser.institutionId,
          id: { not: currentUser.id },
          OR: [
            ...(changedStudentNumber ? [{ studentNumber: requestedStudentNumber as string }] : []),
            ...(changedRegistrationNumber ? [{ registrationNumber: requestedRegistrationNumber as string }] : []),
          ],
        },
        select: { id: true },
      });
      if (collision) {
        if (isPlatformAdmin) {
          return NextResponse.json({ code: 'IDENTIFIER_CONFLICT', error: 'An identifier conflicts with another record in this institution.' }, { status: 409 });
        }
        const pending = await db.identifierClaim.findFirst({
          where: {
            institutionId: currentUser.institutionId,
            claimantId: currentUser.id,
            status: 'PENDING',
            studentNumber: changedStudentNumber ? requestedStudentNumber : null,
            registrationNumber: changedRegistrationNumber ? requestedRegistrationNumber : null,
          },
          select: { id: true },
        });
        const claim = pending ?? await db.identifierClaim.create({
          data: {
            institutionId: currentUser.institutionId,
            claimantId: currentUser.id,
            studentNumber: changedStudentNumber ? requestedStudentNumber : null,
            registrationNumber: changedRegistrationNumber ? requestedRegistrationNumber : null,
          },
          select: { id: true },
        });
        return NextResponse.json({
          code: 'IDENTIFIER_REVIEW_PENDING',
          message: 'This change was sent to your institution administrator for review.',
          claimId: claim.id,
        }, { status: 202 });
      }
    }

    let phoneVerified = false;
    if (phoneNumber && (phoneNumber !== currentUser.phoneNumber || !currentUser.phoneVerifiedAt)) {
      if (!firebaseIdToken) {
        return NextResponse.json({ error: 'Phone verification is required to update phone number.' }, { status: 400 });
      }
      try {
        const decodedToken = await verifyFirebaseToken(firebaseIdToken);
        if (decodedToken.phone_number !== phoneNumber) {
          return NextResponse.json({ error: 'The verified phone number does not match.' }, { status: 400 });
        }
        phoneVerified = true;
      } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        return NextResponse.json({ error: 'Invalid or expired phone verification token.' }, { status: 401 });
      }
    }

    // Check permissions for isActive
    let finalIsActive = undefined;
    if (isActive !== undefined) {
      if (!isPlatformAdmin) {
        return NextResponse.json({ error: 'Forbidden. Only admins can toggle account status.' }, { status: 403 });
      }
      finalIsActive = isActive;
    }

    const updateData: any = {
      fullName,
      ...(requestedStudentNumber !== undefined ? { studentNumber: requestedStudentNumber } : {}),
      ...(requestedRegistrationNumber !== undefined ? { registrationNumber: requestedRegistrationNumber } : {}),
      phoneNumber,
      ...(phoneVerified ? { phoneVerifiedAt: new Date() } : {}),
      ...(finalIsActive !== undefined ? { isActive: finalIsActive } : {})
    };

    if (acceptedTerms !== undefined) {
      if (acceptedTerms === true) updateData.acceptedTerms = true;
    }
    if (finalIsActive === false) updateData.sessionVersion = { increment: 1 };

    let user;
    try {
      user = await db.user.update({
        where: { id: (await params).id },
        data: updateData,
        select: { id: true, fullName: true, email: true, studentNumber: true,
          registrationNumber: true, phoneNumber: true, acceptedTerms: true, isActive: true },
      });
      if (acceptedTerms === true && !currentUser.acceptedTerms && db.auditLog?.create) {
        await db.auditLog.create({
          data: {
            userId: currentUser.id,
            action: 'POLICY_CONSENT_RECORDED',
            details: JSON.stringify({
              policyVersion: POLICY_VERSION,
              channel: 'profile-onboarding',
            }),
          },
        });
      }
    } catch (error) {
      const prismaError = error as { code?: string; meta?: { target?: unknown } };
      const target = Array.isArray(prismaError.meta?.target) ? prismaError.meta?.target.join(' ') : String(prismaError.meta?.target ?? '');
      const identifierConflict = prismaError.code === 'P2002' && (target.includes('studentNumber') || target.includes('registrationNumber'));
      if (!identifierConflict || isPlatformAdmin || (!changedStudentNumber && !changedRegistrationNumber)) throw error;
      const claim = await db.identifierClaim.create({
        data: {
          institutionId: currentUser.institutionId,
          claimantId: currentUser.id,
          studentNumber: changedStudentNumber ? requestedStudentNumber : null,
          registrationNumber: changedRegistrationNumber ? requestedRegistrationNumber : null,
        },
        select: { id: true },
      });
      return NextResponse.json({
        code: 'IDENTIFIER_REVIEW_PENDING',
        message: 'This change was sent to your institution administrator for review.',
        claimId: claim.id,
      }, { status: 202 });
    }

    return NextResponse.json({ data: user });
  } catch (err: any) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (err?.code === 'P2002') {
      return NextResponse.json({ error: 'Student number or registration number already in use' }, { status: 400 });
    }
    logApiError('Failed to update user', err, {
      request: req,
      route: '/api/v1/users/[id]',
      action: 'UPDATE',
      prismaCode: err?.code ?? 'UNKNOWN_ERROR',
    });
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    
    const scope = await loadCurrentScope(scopeHeader);
    
    const caller = await db.user.findUnique({
      where: { id: scope.userId },
      include: { roles: true }
    });
    const isPlatformAdmin = caller?.roles.some(r => r.role === 'PLATFORM_ADMIN');

    if (scope.userId !== (await params).id && !isPlatformAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Delete user (Prisma cascade will handle the rest)
    const target = await db.user.findUnique({ where: { id: (await params).id }, select: { institutionId: true } });
    if (!target || target.institutionId !== caller?.institutionId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    await db.user.delete({
      where: { id: (await params).id }
    });

    // Clear auth cookie if deleting self
    if (scope.userId === (await params).id) {
      (await cookies()).delete('talora_token');
    }

    return NextResponse.json({ message: 'Account deleted successfully' });
  } catch (err: any) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to delete user', err, {
      request: req,
      route: '/api/v1/users/[id]',
      action: 'DELETE',
    });
    return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 });
  }
}
