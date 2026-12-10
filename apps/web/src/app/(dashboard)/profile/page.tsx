import './profile.css';
import { loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { headers } from 'next/headers';
import { db } from '@talora/database';
import ProfileForm from './ProfileForm';
import ChangePasswordForm from './ChangePasswordForm';
import DeleteAccountButton from './DeleteAccountButton';
import SchoolEmailVerification from './SchoolEmailVerification';
import EmailChangeForm from './EmailChangeForm';

export default async function ProfilePage({ searchParams }: {
  searchParams?: Promise<{ course?: string | string[] }>;
}) {
  const course = (await searchParams)?.course;
  const returnToCourse = typeof course === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(course)
    ? `/courses/${course}` : undefined;
  const scopeHeader = (await headers()).get('x-user-scope');
  let user: any = null;

  if (scopeHeader) {
    try {
      const scope = await loadCurrentScope(scopeHeader);
      user = await db.user.findUnique({
        where: { id: scope.userId },
        include: {
          roles: {
            include: { class: true }
          }
        }
      });
    } catch (e) {
      console.error('Failed to load profile:', e);
    }
  }

  if (!user) {
    return (
      <div className="ledger-panel" style={{ padding: '2rem', textAlign: 'center' }}>
        <p style={{ color: 'var(--color-text-muted)' }}>Could not load your profile.</p>
      </div>
    );
  }

  const roleLabels: Record<string, string> = {
    STUDENT: 'Student',
    CLASS_REPRESENTATIVE: 'Class representative',
    PLATFORM_ADMIN: 'Institution administrator',
  };
  const primaryRole = ['PLATFORM_ADMIN', 'CLASS_REPRESENTATIVE', 'STUDENT']
    .find(role => user.roles.some((entry: { role: string }) => entry.role === role));

  return (
    <div className="profile-page">
      <div className="profile-settings-grid">
        <div className="profile-settings-column">
          <header className="ledger-panel profile-identity">
            <div className="profile-identity-name">
              <span className="profile-monogram" aria-hidden="true">
                {user.fullName.trim().split(/\s+/).map((name: string) => name[0]).join('').slice(0, 2).toUpperCase()}
              </span>
              <div>
                <h1>{user.fullName}</h1>
                {primaryRole && <p>{roleLabels[primaryRole]}</p>}
              </div>
            </div>
            <form action="/api/v1/auth/logout" method="POST">
              <button type="submit" className="btn-secondary">Log out</button>
            </form>
          </header>
          <ProfileForm user={{
            id: user.id,
            fullName: user.fullName,
            studentNumber: user.studentNumber,
            registrationNumber: user.registrationNumber,
            phoneNumber: user.phoneNumber,
          }} />
          <section className="ledger-panel profile-roles">
            <h2>Active roles</h2>
            <ul>
              {user.roles.map((role: { id: string; role: string; class: { name: string } | null }) => (
                <li key={role.id}>
                  <strong>{roleLabels[role.role] ?? role.role}</strong>
                  {role.class && <span>{role.class.name}</span>}
                </li>
              ))}
            </ul>
            <div className="profile-inline">
              <p>{user.schoolEmailVerifiedAt ? 'School webmail verified' : 'Verify your school webmail to view private course details.'}</p>
              {!user.schoolEmailVerifiedAt && <a href="#school-webmail" className="btn-secondary">Verify school webmail</a>}
            </div>
            {user.schoolEmailVerifiedAt && <a className="btn-secondary" href="/courses">View enrolled courses</a>}
          </section>
        </div>
        <div className="profile-settings-column">
          <SchoolEmailVerification returnToCourse={returnToCourse} schoolEmail={user.schoolEmail} verified={!!user.schoolEmailVerifiedAt} />
          <EmailChangeForm email={user.email} verified={!!user.isEmailVerified} />
          <ChangePasswordForm />
          <section className="ledger-panel profile-danger" aria-labelledby="profile-danger-heading">
            <h2 id="profile-danger-heading">Danger zone</h2>
            <p>Delete your Talora account and end this session.</p>
            <DeleteAccountButton userId={user.id} />
          </section>
        </div>
      </div>
    </div>
  );
}
