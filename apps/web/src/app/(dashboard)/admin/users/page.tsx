'use client';

import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/Modals';
import { RepInvitesPanel, type RepInviteClassCohort } from '@/components/admin/RepInvitesPanel';

type RoleType = 'PLATFORM_ADMIN' | 'CLASS_REPRESENTATIVE' | 'GROUP_LEADER' | 'STUDENT';

interface UserRole {
  role: RoleType;
  classId?: string | null;
  class?: { id: string; name: string; year: number } | null;
}

interface User {
  id: string;
  fullName: string;
  email: string;
  studentNumber: string | null;
  registrationNumber: string | null;
  isActive: boolean;
  createdAt: string;
  roles: UserRole[];
}

interface ClassCohort {
  id: string;
  name: string;
  year: number;
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [classes, setClasses] = useState<ClassCohort[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');

  // Edit Modal State
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [pendingAction, setPendingAction] = useState<{ kind: 'toggle' | 'delete'; user: User } | null>(null);
  // editRoles: array of { role, classId }
  const [editRoles, setEditRoles] = useState<{ role: RoleType; classId?: string }[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);
  const [roleError, setRoleError] = useState('');

  const fetchUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const url = new URL('/api/v1/users', window.location.origin);
      if (searchQuery) url.searchParams.append('q', searchQuery);
      if (roleFilter !== 'ALL') url.searchParams.append('role', roleFilter);
      const res = await fetch(url.toString());
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch users');
      setUsers(data.data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchClasses = async () => {
    try {
      // Use the offerings endpoint to get classes — or fetch directly
      const res = await fetch('/api/v1/offerings');
      const data = await res.json();
      // Extract unique classes from offerings
      const seen = new Set<string>();
      const uniqueClasses: ClassCohort[] = [];
      (data.data || []).forEach((o: any) => {
        if (o.class && !seen.has(o.class.id)) {
          seen.add(o.class.id);
          uniqueClasses.push(o.class);
        }
      });
      setClasses(uniqueClasses);
    } catch {
      // Non-critical — classes might not load
    }
  };

  useEffect(() => {
    fetchClasses();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { fetchUsers(); }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, roleFilter]);

  const openEditModal = (user: User) => {
    setRoleError('');
    setEditingUser(user);
    setEditRoles(user.roles.map(r => ({ role: r.role, classId: r.classId || undefined })));
  };

  const toggleRole = (role: RoleType, checked: boolean) => {
    if (checked) {
      setEditRoles(prev => [...prev, { role, classId: undefined }]);
    } else {
      setEditRoles(prev => prev.filter(r => r.role !== role));
    }
  };

  const setClassForRole = (role: RoleType, classId: string) => {
    setEditRoles(prev => prev.map(r => r.role === role ? { ...r, classId } : r));
  };

  const handleRoleSave = async () => {
    if (!editingUser) return;

    // Validate CLASS_REPRESENTATIVE has a classId
    const repEntry = editRoles.find(r => r.role === 'CLASS_REPRESENTATIVE');
    if (repEntry && !repEntry.classId) {
      setRoleError('Please select a class for the Class Representative role.');
      return;
    }

    setSavingRoles(true);
    setRoleError('');
    try {
      const res = await fetch(`/api/v1/users/${editingUser.id}/roles`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roles: editRoles })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save roles');

      setUsers(users.map(u => u.id === editingUser.id ? { ...u, roles: editRoles } : u));
      setEditingUser(null);
      toast.success('Roles updated successfully.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save roles';
      setRoleError(message);
      toast.error(message);
    } finally {
      setSavingRoles(false);
    }
  };

  const handleToggleActive = async (user: User) => {
    try {
      const res = await fetch(`/api/v1/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !user.isActive })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update status');
      setUsers(users.map(u => u.id === user.id ? { ...u, isActive: !user.isActive } : u));
      toast.success(user.isActive ? `${user.fullName} suspended.` : `${user.fullName} activated.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleDeleteAccount = async (user: User) => {
    try {
      const res = await fetch(`/api/v1/users/${user.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete account');
      setUsers(users.filter(u => u.id !== user.id));
      toast.success(`${user.fullName} deleted.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete account');
    }
  };

  const roleOptions: RoleType[] = ['PLATFORM_ADMIN', 'CLASS_REPRESENTATIVE', 'GROUP_LEADER', 'STUDENT'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', position: 'relative' }}>
      <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: '0.375rem' }}>Platform admin</div>
          <h1>User directory</h1>
          <p style={{ color: 'var(--color-text-secondary)', margin: 0, fontSize: '0.875rem' }}>
            Manage platform users, role assignments, and account access.
          </p>
        </div>
      </header>

      <RepInvitesPanel
        onClassesLoaded={(loadedClasses: RepInviteClassCohort[]) => {
          if (loadedClasses.length > 0) {
            setClasses(loadedClasses);
          }
        }}
      />

      <div className="ledger-panel" style={{ padding: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: '0.875rem', alignItems: 'center', flexWrap: 'wrap', flex: 1, maxWidth: '640px' }}>
          <input
            type="text"
            placeholder="Search by name, email, or ID"
            aria-label="Search users"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input"
            style={{ flex: '1 1 240px', minWidth: 0, minHeight: '44px' }}
          />
          <select
            aria-label="Filter users by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="select"
            style={{ width: 'auto', minWidth: '160px', minHeight: '44px' }}
          >
            <option value="ALL">All roles</option>
            <option value="PLATFORM_ADMIN">Platform admin</option>
            <option value="CLASS_REPRESENTATIVE">Class rep</option>
            <option value="GROUP_LEADER">Group leader</option>
            <option value="STUDENT">Student</option>
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" style={{ padding: '1rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '8px' }}>
          {error}
        </div>
      )}

      <div className="ledger-panel" style={{ overflowX: 'auto' }}>
        <table className="data-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Roles</th>
              <th>Status</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', padding: '2rem' }}>Loading users…</td></tr>
            ) : users.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', padding: '2rem' }}>No users found.</td></tr>
            ) : (
              users.map((user) => (
                <tr key={user.id} style={{ opacity: user.isActive ? 1 : 0.6 }}>
                  <td data-label="Name" style={{ color: 'var(--color-text-primary)' }}>
                    <div style={{ fontWeight: 500, fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>{user.fullName}</div>
                    <div className="reg-number">{user.studentNumber || 'No ID'}</div>
                  </td>
                  <td data-label="Email" style={{ color: 'var(--color-text-secondary)' }}>{user.email}</td>
                  <td data-label="Roles">
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {user.roles.map(r => (
                        <span key={r.role} className="badge" style={{
                          background: r.role === 'PLATFORM_ADMIN' ? 'var(--color-danger-bg)' : r.role === 'GROUP_LEADER' ? 'var(--color-accent-violet-bg)' : 'var(--color-primary-transparent)',
                          color: r.role === 'PLATFORM_ADMIN' ? 'var(--color-danger)' : r.role === 'GROUP_LEADER' ? 'var(--color-accent-violet)' : 'var(--color-primary)'
                        }}>
                          {r.role.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c: string) => c.toUpperCase())}{r.role === 'CLASS_REPRESENTATIVE' && !r.classId ? ' ⚠️' : ''}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td data-label="Status">
                    <span className={`badge ${user.isActive ? 'badge-success' : 'badge-danger'}`}>
                      {user.isActive ? 'Active' : 'Suspended'}
                    </span>
                  </td>
                  <td data-label="Actions" style={{ textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                      <button type="button" onClick={() => setPendingAction({ kind: 'toggle', user })} className="btn-secondary" style={{ padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}>
                        {user.isActive ? 'Suspend' : 'Activate'}
                      </button>
                      <button type="button" onClick={() => openEditModal(user)} className="btn-primary" style={{ padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}>
                        Edit roles
                      </button>
                      <button type="button" onClick={() => setPendingAction({ kind: 'delete', user })} className="btn-ghost" style={{ padding: '0.25rem 0.75rem', fontSize: '0.75rem', color: 'var(--color-danger)' }}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Edit Roles Modal */}
      <Modal
        open={editingUser !== null}
        onOpenChange={open => {
          if (!open && !savingRoles) {
            setEditingUser(null);
            setRoleError('');
          }
        }}
        title="Edit roles"
        description={editingUser?.fullName}
        className="max-w-md"
      >
        <div className="flex flex-col gap-4">
          {roleError && (
            <div role="alert" style={{ padding: '0.75rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.875rem' }}>
              {roleError}
            </div>
          )}

          {roleOptions.map(role => {
            const isChecked = editRoles.some(r => r.role === role);
            const entry = editRoles.find(r => r.role === role);
            const checkboxId = `edit-role-${role.toLowerCase()}`;
            return (
              <div key={role}>
                <label htmlFor={checkboxId} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }}>
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={isChecked}
                    onChange={(e) => toggleRole(role, e.target.checked)}
                    style={{ width: '18px', height: '18px' }}
                  />
                  <span style={{ fontSize: '0.9375rem', color: 'var(--color-text-primary)' }}>
                    {role.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c: string) => c.toUpperCase())}
                  </span>
                </label>

                {role === 'CLASS_REPRESENTATIVE' && isChecked && (
                  <div style={{ marginTop: '0.5rem', marginLeft: '1.75rem' }}>
                    <label htmlFor="edit-rep-class" style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', display: 'block', marginBottom: '0.25rem' }}>
                      Assign to class <span style={{ color: 'var(--color-danger)' }}>*</span>
                    </label>
                    <select
                      id="edit-rep-class"
                      value={entry?.classId || ''}
                      onChange={(e) => setClassForRole(role, e.target.value)}
                      className="select"
                      style={{ width: '100%', borderColor: entry?.classId ? undefined : 'var(--color-danger)' }}
                    >
                      <option value="">— Select a class —</option>
                      {classes.map(c => (
                        <option key={c.id} value={c.id}>{c.name} ({c.year})</option>
                      ))}
                    </select>
                    {!entry?.classId && (
                      <p style={{ fontSize: '0.75rem', color: 'var(--color-danger)', marginTop: '0.25rem' }}>
                        Required: select the class this rep manages.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex justify-end gap-2.5 pt-2">
            <button type="button" className="btn-secondary" onClick={() => { setEditingUser(null); setRoleError(''); }} disabled={savingRoles}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={handleRoleSave} disabled={savingRoles}>
              {savingRoles ? 'Saving…' : 'Save roles'}
            </button>
          </div>
        </div>
      </Modal>
      <ConfirmModal
        isOpen={pendingAction !== null}
        onClose={() => setPendingAction(null)}
        onConfirm={() => {
          if (!pendingAction) return;
          if (pendingAction.kind === 'toggle') {
            void handleToggleActive(pendingAction.user);
          } else {
            void handleDeleteAccount(pendingAction.user);
          }
        }}
        title={
          pendingAction?.kind === 'delete'
            ? `Delete ${pendingAction.user.fullName}'s account?`
            : pendingAction?.user.isActive
              ? `Suspend ${pendingAction.user.fullName}?`
              : `Activate ${pendingAction?.user.fullName ?? 'user'}?`
        }
        description={
          pendingAction?.kind === 'delete'
            ? 'This permanently removes the account and associated user records. This action cannot be undone.'
            : pendingAction?.user.isActive
              ? 'This user will immediately lose access to Talora until reactivated.'
              : 'This user will regain access to Talora with their assigned roles.'
        }
        confirmText={
          pendingAction?.kind === 'delete'
            ? 'Delete account'
            : pendingAction?.user.isActive
              ? 'Suspend'
              : 'Activate'
        }
        destructive={pendingAction?.kind === 'delete' || pendingAction?.user.isActive === true}
      />
    </div>
  );
}
