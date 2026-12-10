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
          },
          enrollments: {
            where: { status: 'ACTIVE' },
            include: { offering: { include: { unit: true, class: true, term: true } } }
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

  return (
    <div className="profile-page">
      <header className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
          <div style={{ width: '72px', height: '72px', borderRadius: 'var(--radius-lg)', flexShrink: 0, background: 'var(--color-primary-transparent)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.75rem', fontFamily: 'var(--font-display)', fontStyle: 'italic', fontWeight: 700, border: '2px solid var(--color-primary)' }}>
            {user.fullName.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase()}
          </div>
          <div>
            <h1>{user.fullName}</h1>
          </div>
        </div>
        <div className="page-header-actions" style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
          <form action="/api/v1/auth/logout" method="POST">
            <button type="submit" className="btn-secondary" style={{ color: 'var(--color-text-secondary)', borderColor: 'var(--border-subtle)' }}>
              Log out
            </button>
          </form>
        </div>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '1.5rem' }}>
        <SchoolEmailVerification returnToCourse={returnToCourse} schoolEmail={user.schoolEmail} verified={!!user.schoolEmailVerifiedAt} />
        <EmailChangeForm email={user.email} verified={!!user.isEmailVerified} />
        {/* Personal Details */}
        <ProfileForm user={{
          id: user.id,
          fullName: user.fullName,
          studentNumber: user.studentNumber,
          registrationNumber: user.registrationNumber,
          phoneNumber: user.phoneNumber,
        }} />
        
        {/* Password Change */}
        <ChangePasswordForm />
      </div>

      <div className="profile-grid">
        {/* Roles and Permissions */}
        <div className="ledger-panel" style={{ padding: '1.5rem' }}>
          <h2>Active roles</h2>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {user.roles.map((role: any) => (
              <div key={role.id} className="profile-card" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span className="roster-dot filled" />
                <div>
                  <div style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--color-text-primary)' }}>
                    {role.role.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c: string) => c.toUpperCase())}
                  </div>
                  {role.class && (
                    <div className="reg-number">{role.class.name}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Enrolled Courses */}
        {user.schoolEmailVerifiedAt ? <div className="ledger-panel" style={{ padding: '1.5rem' }}>
          <h2>Enrolled courses</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {user.enrollments.map((enrollment: any) => (
              <div key={enrollment.id} className="profile-card" style={{ fontSize: '0.875rem', color: 'var(--color-text-primary)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>
                    <strong>{enrollment.offering.unit.code}</strong> — {enrollment.offering.unit.title}
                  </div>
                  <span className="badge badge-success" style={{ flexShrink: 0, marginLeft: '0.5rem' }}>Active</span>
                </div>
                <div className="reg-number" style={{ marginTop: '0.25rem' }}>
                  {enrollment.offering.term.name} • {enrollment.offering.class.name}
                </div>
              </div>
            ))}
            {user.enrollments.length === 0 && (
              <div style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>Not enrolled in any courses yet.</div>
            )}
          </div>
        </div> : <aside className="ledger-panel profile-inline">
          <p>Verify your school webmail to view private course details.</p>
          <a href="#school-webmail" className="btn-secondary">Verify school webmail</a>
        </aside>}
      </div>
      <section className="ledger-panel profile-danger" aria-labelledby="profile-danger-heading">
        <h2 id="profile-danger-heading">Danger zone</h2>
        <p>Delete your Talora account and end this session.</p>
        <DeleteAccountButton userId={user.id} />
      </section>
    </div>
  );
}
