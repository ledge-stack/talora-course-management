import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { sendEmail } from '@/lib/email';
import { cookies } from 'next/headers';
import { verifyFirebaseToken } from '@/lib/firebase-admin';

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
    if (!isPlatformAdmin && typeof email === 'string' && email.trim().toLowerCase() !== currentUser.email.toLowerCase()) {
      return NextResponse.json({ error: 'Email changes require verification; contact your institution administrator for help.' }, { status: 409 });
    }
    if (!isPlatformAdmin && ((studentNumber !== undefined && studentNumber !== currentUser.studentNumber) ||
      (registrationNumber !== undefined && registrationNumber !== currentUser.registrationNumber)))
      return NextResponse.json({ error: 'Contact an administrator to correct academic identifiers' }, { status: 403 });

    let phoneVerified = false;
    if (phoneNumber && phoneNumber !== currentUser.phoneNumber) {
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

    let emailChanged = false;

    if (email && email !== currentUser.email) {
      emailChanged = true;
    }

    const updateData: any = {
      fullName, 
      ...(typeof email === 'string' ? { email: email.trim().toLowerCase() } : {}),
      studentNumber, 
      registrationNumber,
      phoneNumber,
      ...(phoneVerified ? { phoneVerifiedAt: new Date() } : {}),
      ...(emailChanged ? { isEmailVerified: false, verificationToken: null, verificationTokenExpires: null } : {}),
      ...(finalIsActive !== undefined ? { isActive: finalIsActive } : {})
    };

    if (acceptedTerms !== undefined) {
      if (acceptedTerms === true) updateData.acceptedTerms = true;
    }
    if (emailChanged || finalIsActive === false) updateData.sessionVersion = { increment: 1 };

    const user = await db.user.update({
      where: { id: (await params).id },
      data: updateData,
      select: { id: true, fullName: true, email: true, studentNumber: true,
        registrationNumber: true, phoneNumber: true, acceptedTerms: true, isActive: true },
    });

    return NextResponse.json({ data: user, emailChanged });
  } catch (err: any) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (err.code === 'P2002') {
      return NextResponse.json({ error: 'Email, student number, or registration number already in use' }, { status: 400 });
    }
    return NextResponse.json({ error: err.message }, { status: 500 });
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
    console.error('Delete user error:', err);
    return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 });
  }
}
