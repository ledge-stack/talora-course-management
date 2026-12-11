'use client';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ChevronDown, X } from 'lucide-react';
import { withOffering } from '@/lib/workspace-links';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal, PromptModal } from '@/components/ui/Modals';
import ClassSettingsModal from './ClassSettingsModal';
import AssignUngroupedDnD from './AssignUngroupedDnD';
import ArchiveGroupDialog from './ArchiveGroupDialog';
import {
  canShowLeaderContactInJoinContext,
  getGroupDiscoveryBadges,
} from '@/lib/activation-state';

type Group = {
  id: string;
  name: string;
  sequenceNumber?: number;
  leader: string;
  leaderId: string;
  membersCount: number;
  status: string;
  capacity: number;
  isOpen: boolean;
  isLocked?: boolean;
  reservedPlaces?: number;
  roster?: { id: string; name: string }[];
};

type PendingRequest = {
  id: string;
  groupId: string;
  targetGroupId?: string | null;
  studentName: string;
  studentNumber?: string | null;
  reason: string;
};

const EMPTY_REQUEST_DETAILS: { id: string; groupId: string }[] = [];
const EMPTY_PENDING_GROUP_IDS: string[] = [];

function groupAvailability(group: Group) {
  if (group.isLocked || group.status === 'LOCKED' || group.status === 'ARCHIVED') return 'locked';
  if (group.membersCount + (group.reservedPlaces ?? 0) >= group.capacity) return 'full';
  return group.isOpen ? 'open' : 'request';
}

function GroupRollCall({ group, minGroupSize }: { group: Group; minGroupSize: number }) {
  return (
    <span className="groups-discovery-roll-call">
      <span className="roster-dots" aria-hidden="true">
        {Array.from({ length: Math.max(group.capacity, group.membersCount) }, (_, index) => {
          const filled = index < group.membersCount;
          const overLimit = filled && index >= group.capacity;
          const metMinimum = filled && group.membersCount >= minGroupSize;
          return <span key={index} style={overLimit ? { backgroundColor: 'var(--color-danger)' } : undefined} className={`roster-dot${filled ? ' filled' : ''}${overLimit ? ' danger' : metMinimum ? ' complete' : ''}`} />;
        })}
      </span>
      {group.status === 'COMPLETE' && <span className="groups-roll-call-minimum text-xs text-text-secondary">Met minimum</span>}
    </span>
  );
}

export default function GroupsClient({ 
  groups,
  isUserInGroup: initialIsUserInGroup,
  userGroupId: initialUserGroupId,
  ownPendingGroupIds = EMPTY_PENDING_GROUP_IDS,
  ownRequestDetails = EMPTY_REQUEST_DETAILS,
  currentUserId,
  isRep,
  offeringId,
  pendingRequests = [],
  minGroupSize,
  maxGroupSize,
  studentView = false,
  createGroupAction,
}: { 
  groups: Group[],
  ownPendingGroupIds?: string[],
  ownRequestDetails?: { id: string; groupId: string }[],
  isUserInGroup?: boolean,
  userGroupId?: string | null,
  currentUserId?: string,
  isRep?: boolean,
  offeringId?: string,
  pendingRequests?: PendingRequest[],
  minGroupSize?: number,
  maxGroupSize?: number,
  studentView?: boolean,
  createGroupAction?: React.ReactNode,
}) {
  const router = useRouter();
  const [userGroupId, setUserGroupId] = useState(initialUserGroupId);
  const [isUserInGroup, setIsUserInGroup] = useState(!!initialUserGroupId || !!initialIsUserInGroup);
  const [ownRequests, setOwnRequests] = useState(ownRequestDetails);
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);
  const exitConfirmationRef = useRef<HTMLElement | null>(null);
  useEffect(() => { if (cancelTarget || leaveTarget) exitConfirmationRef.current?.focus(); }, [cancelTarget, leaveTarget]);
  useEffect(() => { setOwnRequests(ownRequestDetails); }, [ownRequestDetails]);
  const [pendingGroupIds, setPendingGroupIds] = useState(ownPendingGroupIds);
  const [joinTarget, setJoinTarget] = useState<Group | null>(null);
  const [joinReason, setJoinReason] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joinNotice, setJoinNotice] = useState('');
  const joinBusy = useRef(false);
  const scrollToJoinFeedback = useRef(false);
  const pendingRequestHeadingRef = useRef<HTMLHeadingElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [focusPendingRequest, setFocusPendingRequest] = useState(false);
  useEffect(() => {
    if (focusPendingRequest) {
      pendingRequestHeadingRef.current?.focus();
      setFocusPendingRequest(false);
    }
  }, [focusPendingRequest]);

  const joinFeedbackRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (scrollToJoinFeedback.current && (joinNotice || joinError)) {
      joinFeedbackRef.current?.focus();
      scrollToJoinFeedback.current = false;
    }
  }, [joinNotice, joinError]);
  useEffect(() => { setUserGroupId(initialUserGroupId); setIsUserInGroup(!!initialUserGroupId || !!initialIsUserInGroup); }, [initialUserGroupId, initialIsUserInGroup]);
  useEffect(() => { setPendingGroupIds(ownPendingGroupIds); }, [ownPendingGroupIds]);
  const [localGroups, setLocalGroups] = useState<Group[]>(groups);
  React.useEffect(() => {
    setLocalGroups(groups);
  }, [groups]);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const groupActionsRef = useRef<HTMLButtonElement | null>(null);
  const archiveBusy = useRef(false);
  const [archiveTarget, setArchiveTarget] = useState<Group | null>(null);
  const [archiveError, setArchiveError] = useState('');
  const [archiveNotice, setArchiveNotice] = useState('');
  const [dropdownPos, setDropdownPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const MENU_WIDTH = 180;
  const [showRequestsFor, setShowRequestsFor] = useState<string | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const groupMutationBusy = useRef(false);
  const [leaderContacts, setLeaderContacts] = useState<Record<string, string | null>>({});
  const [contactErrors, setContactErrors] = useState<Record<string, string>>({});
  const [loadingContactFor, setLoadingContactFor] = useState<string | null>(null);

  const [showRenameGroup, setShowRenameGroup] = useState<{ id: string, name: string } | null>(null);
  const [newGroupName, setNewGroupName] = useState('');

  const [showReserveSpot, setShowReserveSpot] = useState<string | null>(null);
  const [reserveStudentNumber, setReserveStudentNumber] = useState('');

  const [showMembersGroup, setShowMembersGroup] = useState<string | null>(null);
  const [groupMembers, setGroupMembers] = useState<{ id: string, fullName: string, studentNumber: string, phoneNumber?: string | null, isLeader: boolean }[]>([]);

  const [showTransferLeadership, setShowTransferLeadership] = useState<string | null>(null);
  const [confirmBulkAutoAssign, setConfirmBulkAutoAssign] = useState(false);
  const [addMemberGroupId, setAddMemberGroupId] = useState<string | null>(null);
  const [pendingRemoveMember, setPendingRemoveMember] = useState<{ groupId: string; memberId: string } | null>(null);
  const [pendingLockGroupId, setPendingLockGroupId] = useState<string | null>(null);

  const [showUngrouped, setShowUngrouped] = useState(false);
  const [ungroupedStudents, setUngroupedStudents] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [selectedGroupForStudent, setSelectedGroupForStudent] = useState<Record<string, string>>({});

  // Close dropdown when user scrolls or clicks outside
  useEffect(() => {
    const close = () => { setOpenDropdownId(null); setDropdownPos(null); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, []);

  const filteredGroups = localGroups.filter(g => {
    const matchesSearch = 
      g.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
      g.leader.toLowerCase().includes(searchTerm.toLowerCase());
      
    const matchesStatus = statusFilter === 'all'
      || (statusFilter === 'open' && groupAvailability(g) === 'open' && g.id !== userGroupId)
      || (statusFilter === 'LOCKED' && !!g.isLocked)
      || g.status === statusFilter;
    
    return matchesSearch && matchesStatus;
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const handleShowLeaderContact = async (groupId: string) => {
    if (Object.prototype.hasOwnProperty.call(leaderContacts, groupId)) return;
    setLoadingContactFor(groupId);
    setContactErrors(prev => ({ ...prev, [groupId]: '' }));
    try {
      const response = await fetch(`/api/v1/groups/${groupId}/contact`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load leader contact');
      setLeaderContacts(prev => ({ ...prev, [groupId]: result.data?.phoneNumber || null }));
    } catch (error: any) {
      setContactErrors(prev => ({ ...prev, [groupId]: error.message || 'Could not load leader contact' }));
    } finally {
      setLoadingContactFor(null);
    }
  };

  const reportError = (error: unknown, fallback: string) => {
    const message = error instanceof Error && error.message ? error.message : fallback;
    setJoinError(message);
    toast.error(message);
    return message;
  };

  const reportSuccess = (message: string) => {
    setJoinError('');
    setJoinNotice(message);
    toast.success(message);
  };

  const handleFetchUngrouped = async () => {
    if (!offeringId) return;
    setLoading(true);
    setJoinError('');
    try {
      const res = await fetch(`/api/v1/offerings/${offeringId}/students/ungrouped`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to fetch ungrouped students');
      setUngroupedStudents(data.data);
      setShowUngrouped(true);
    } catch (err: unknown) {
      reportError(err, 'Failed to fetch ungrouped students');
    } finally {
      setLoading(false);
    }
  };

  const handleForceAssign = async (studentId: string, groupId: string) => {
    if (!groupId) throw new Error('Select a group first');
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || data.error || 'Failed to assign');
      }
      setUngroupedStudents(prev => prev.filter(s => s.id !== studentId));
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleAutoAssign = async () => {
    if (!offeringId) return;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch('/api/v1/groups/auto-assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offeringId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to auto-assign');
      reportSuccess(data.message || 'Auto-assigned to a group.');
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to auto-assign');
    } finally {
      setLoading(false);
    }
  };

  const handleBulkAutoAssign = async () => {
    if (!offeringId) return;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch(`/api/v1/offerings/${offeringId}/groups/bulk-auto-assign`, {
        method: 'POST'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to bulk assign');
      reportSuccess(data.message || 'All ungrouped students have been assigned.');
      setShowUngrouped(false);
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to bulk assign');
    } finally {
      setLoading(false);
    }
  };

  const submitGroupJoin = async (group: Group, reason?: string) => {
    if (joinBusy.current) return;
    joinBusy.current = true;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    const requesting = !!reason;
    try {
      const response = await fetch(requesting ? '/api/v1/group-change-requests' : `/api/v1/groups/${group.id}/join`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requesting ? { groupId: userGroupId || group.id, targetGroupId: userGroupId ? group.id : null, reason } : {}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) router.refresh();
        throw new Error(result.message || result.error || 'Could not save your group choice. Try again.');
      }
      if (requesting || result.data?.status === 'PENDING') {
        setPendingGroupIds(current => Array.from(new Set([...current, group.id])));
        if (typeof result.data?.id === 'string') setOwnRequests(current => [...current.filter(item => item.groupId !== group.id), { id: result.data.id, groupId: group.id }]);
        scrollToJoinFeedback.current = false;
        setFocusPendingRequest(true);
      } else {
        setUserGroupId(group.id);
        setIsUserInGroup(true);
        setPendingGroupIds([]);
        setOwnRequests([]);
        setJoinNotice(`You joined ${group.name}.`);
      }
      setJoinTarget(null);
      setJoinReason('');
      router.refresh();
    } catch (error) {
      setJoinError(error instanceof Error ? error.message : 'Could not save your group choice. Try again.');
    } finally {
      joinBusy.current = false;
      setLoading(false);
    }
  };

  const handleJoinGroup = (groupId: string, event: React.MouseEvent, isOpen: boolean) => {
    event.stopPropagation();
    const group = localGroups.find(item => item.id === groupId);
    if (!group || loading || pendingGroupIds.includes(groupId)) return;
    setJoinError('');
    if (!isOpen || userGroupId) {
      setJoinTarget(group);
      setJoinReason('');
    } else {
      void submitGroupJoin(group);
    }
  };

  const handleToggleOpen = async (groupId: string, currentIsOpen: boolean, e: React.MouseEvent) => {
    e.stopPropagation();
    if (groupMutationBusy.current) return;
    groupMutationBusy.current = true;
    setLoading(true);
    setJoinError('');
    try {
      const res = await fetch(`/api/v1/groups/${groupId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isOpen: !currentIsOpen })
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.message || result.error || 'Failed to toggle open status');
      setLocalGroups(prev => prev.map(g => g.id === groupId ? { ...g, isOpen: result.data.isOpen } : g));
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to toggle open status');
    } finally {
      groupMutationBusy.current = false;
      setLoading(false);
    }
  };

  const handleAddByStudentNumber = async (groupId: string, rawStudentNumber: string) => {
    if (groupMutationBusy.current) return;
    const studentNumber = rawStudentNumber.trim();
    if (!studentNumber) return;
    groupMutationBusy.current = true;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentNumber })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to add student');
      setLocalGroups(prev => prev.map(g => g.id === groupId ? { ...g, membersCount: g.membersCount + 1 } : g));
      reportSuccess('Student added successfully!');
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to add student');
    } finally {
      groupMutationBusy.current = false;
      setLoading(false);
    }
  };

  const handleProcessRequest = async (requestId: string, status: 'APPROVED' | 'REJECTED') => {
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch(`/api/v1/group-change-requests/${requestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to process request');

      const remainingForGroup = pendingRequests.filter(r => r.id !== requestId && (r.targetGroupId || r.groupId) === showRequestsFor);
      if (remainingForGroup.length === 0) {
        setShowRequestsFor(null);
      }

      reportSuccess(status === 'APPROVED' ? 'Join request approved.' : 'Join request rejected.');
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to process request');
    } finally {
      setLoading(false);
    }
  };

  const handleLeaveGroup = (groupId: string) => {
    setJoinError('');
    setJoinNotice('');
    setCancelTarget(null);
    setLeaveTarget(groupId);
  };

  const confirmLeaveGroup = async () => {
    if (!leaveTarget || joinBusy.current) return;
    joinBusy.current = true;
    setLoading(true);
    setJoinError('');
    try {
      const response = await fetch(`/api/v1/groups/${leaveTarget}/members/${currentUserId}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || result.error || 'Could not leave this group. Try again.');
      setUserGroupId(null);
      setIsUserInGroup(false);
      setLeaveTarget(null);
      setPendingGroupIds([]);
      setOwnRequests([]);
      setJoinNotice('You left the group. Your course enrollment is still active.');
      router.refresh();
    } catch (error) {
      setJoinError(error instanceof Error ? error.message : 'Could not leave this group. Try again.');
    } finally { joinBusy.current = false; setLoading(false); }
  };

  const cancelOwnRequest = async () => {
    if (!cancelTarget || joinBusy.current) return;
    joinBusy.current = true;
    setLoading(true);
    setJoinError('');
    try {
      const response = await fetch(`/api/v1/group-change-requests/${cancelTarget}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.status !== 'CANCELLED') throw new Error(result.error || 'Could not cancel the request. Reload and try again.');
      const cancelled = ownRequests.find(item => item.id === cancelTarget);
      setOwnRequests(current => current.filter(item => item.id !== cancelTarget));
      if (cancelled) setPendingGroupIds(current => current.filter(id => id !== cancelled.groupId));
      setCancelTarget(null);
      setJoinNotice('Request cancelled. Your current membership has not changed.');
      router.refresh();
    } catch (error) {
      setJoinError(error instanceof Error ? error.message : 'Could not cancel the request. Try again.');
    } finally { joinBusy.current = false; setLoading(false); }
  };

  const handleRemoveMember = async (groupId: string, memberId: string) => {
    if (groupMutationBusy.current) return;
    groupMutationBusy.current = true;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/members/${memberId}`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to remove member');
      setLocalGroups(prev => prev.map(g => g.id === groupId ? { ...g, membersCount: data.remainingCount } : g));
      setGroupMembers(prev => prev.filter(m => m.id !== memberId));
      reportSuccess('Member removed from group.');
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to remove member');
    } finally {
      groupMutationBusy.current = false;
      setLoading(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showRenameGroup || !newGroupName.trim() || groupMutationBusy.current) return;
    groupMutationBusy.current = true;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch(`/api/v1/groups/${showRenameGroup.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newGroupName })
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.message || result.error || 'Failed to rename group');
      setLocalGroups(prev => prev.map(g => g.id === showRenameGroup.id ? { ...g, name: result.data.name } : g));
      setShowRenameGroup(null);
      reportSuccess('Group renamed.');
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to rename group');
    } finally {
      groupMutationBusy.current = false;
      setLoading(false);
    }
  };

  const handleReserveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showReserveSpot || !reserveStudentNumber.trim() || groupMutationBusy.current) return;
    groupMutationBusy.current = true;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch(`/api/v1/groups/${showReserveSpot}/placeholders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentNumber: reserveStudentNumber })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to reserve spot');
      setLocalGroups(prev => prev.map(g => g.id === showReserveSpot ? { ...g, reservedPlaces: (g.reservedPlaces || 0) + 1 } : g));
      setShowReserveSpot(null);
      setReserveStudentNumber('');
      reportSuccess('Spot reserved.');
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to reserve spot');
    } finally {
      groupMutationBusy.current = false;
      setLoading(false);
    }
  };

  const handleLockGroup = async (groupId: string) => {
    if (groupMutationBusy.current) return;
    groupMutationBusy.current = true;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch(`/api/v1/groups/${groupId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isLocked: true })
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.message || result.error || 'Failed to lock group');
      setLocalGroups(prev => prev.map(g => g.id === groupId ? { ...g, isLocked: result.data.isLocked } : g));
      reportSuccess('Group locked.');
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to lock group');
    } finally {
      groupMutationBusy.current = false;
      setLoading(false);
    }
  };

  const handleArchiveGroup = async () => {
    if (!archiveTarget || archiveBusy.current) return;
    archiveBusy.current = true;
    setLoading(true);
    setArchiveError('');
    try {
      const res = await fetch(`/api/v1/groups/${archiveTarget.id}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Could not archive this group. Please try again.');
      setLocalGroups(prev => prev.filter(g => g.id !== archiveTarget.id));
      setArchiveNotice(`${archiveTarget.name} archived. Its history was retained.`);
      setArchiveTarget(null);
      router.refresh();
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'Could not archive this group. Please try again.');
    } finally {
      archiveBusy.current = false;
      setLoading(false);
    }
  };

  const handleFetchMembers = async (groupId: string, mode: 'view' | 'transfer') => {
    setLoading(true);
    setJoinError('');
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/members/list`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to fetch members');
      setGroupMembers(data.data);
      if (mode === 'view') setShowMembersGroup(groupId);
      if (mode === 'transfer') setShowTransferLeadership(groupId);
    } catch (err: unknown) {
      reportError(err, 'Failed to fetch members');
    } finally {
      setLoading(false);
    }
  };

  const handleTransferLeadership = async (newLeaderId: string) => {
    if (!showTransferLeadership) return;
    setLoading(true);
    setJoinError('');
    setJoinNotice('');
    try {
      const res = await fetch(`/api/v1/groups/${showTransferLeadership}/transfer-leadership`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newLeaderId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to transfer leadership');
      setShowTransferLeadership(null);
      reportSuccess('Leadership transferred.');
      router.refresh();
    } catch (err: unknown) {
      reportError(err, 'Failed to transfer leadership');
    } finally {
      setLoading(false);
    }
  };

  const handleExportExcel = async () => {
    if (!offeringId) return;
    setLoading(true);
    setJoinError('');
    try {
      const res = await fetch(`/api/v1/offerings/${offeringId}/groups/export`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || errData.error || 'Failed to export data');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;

      // Attempt to get filename from Content-Disposition
      const disposition = res.headers.get('Content-Disposition');
      let filename = `groups_list_${offeringId}.xlsx`;
      if (disposition && disposition.indexOf('filename=') !== -1) {
        const matches = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/.exec(disposition);
        if (matches != null && matches[1]) {
          filename = matches[1].replace(/['"]/g, '');
        }
      }
      a.download = filename;

      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err: unknown) {
      reportError(err, 'Failed to export data');
    } finally {
      setLoading(false);
    }
  };

  const myGroup = localGroups.find(group => group.id === userGroupId);
  const singlePendingGroup = pendingGroupIds.length === 1
    ? localGroups.find(group => group.id === pendingGroupIds[0])
    : undefined;
  const joinWarning = !isUserInGroup && pendingGroupIds.length > 0
    ? singlePendingGroup
      ? `Joining cancels your pending request for ${singlePendingGroup.name}.`
      : 'Joining cancels your pending group requests for this course.'
    : null;
  const browseGroups = filteredGroups.filter(group => group.id !== userGroupId || group.leaderId === currentUserId);
  const hasOpenGroups = localGroups.some(group => groupAvailability(group) === 'open');
  const hasJoinableGroups = hasOpenGroups || localGroups.some(group => groupAvailability(group) === 'request');
  const focusGroupSearch = () => {
    const search = searchRef.current;
    if (!search) return;
    search.focus({ preventScroll: true });
    search.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'nearest',
    });
  };

  return (
    <>
      {archiveNotice && <p role="status" className="ledger-panel p-4">{archiveNotice}</p>}
      {archiveTarget && <ArchiveGroupDialog name={archiveTarget.name} hasMembers={archiveTarget.membersCount > 0} busy={loading} error={archiveError}
        onConfirm={() => void handleArchiveGroup()}
        onClose={() => { setArchiveTarget(null); setArchiveError(''); requestAnimationFrame(() => groupActionsRef.current?.focus()); }} />}
      {studentView && currentUserId && (isUserInGroup || pendingGroupIds.length === 0) && <section className="groups-membership ledger-panel p-4" aria-labelledby="group-membership-title">
        <div>
          <h2 id="group-membership-title" className="font-sans text-lg font-semibold">
            {myGroup?.name ?? (isUserInGroup ? 'Your group' : 'You haven’t joined a group')}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            {myGroup ? `${myGroup.membersCount} of ${myGroup.capacity} members`
              : isUserInGroup ? 'You have a group in this course.'
              : hasJoinableGroups ? 'Join an open group or ask to join a group that reviews requests.'
              : 'There are no groups accepting members right now.'}
          </p>
        </div>
        {myGroup && <GroupRollCall group={myGroup} minGroupSize={minGroupSize ?? 1} />}
        <div className="groups-membership-actions">
          {isUserInGroup ? (
            <>
              <Link className="btn-primary min-h-[44px]" href={offeringId ? withOffering('/groups/mine', offeringId) : '/groups/mine'}>Open my group</Link>
              {myGroup && !isRep && myGroup.leaderId !== currentUserId && <button type="button" className="btn-ghost min-h-[44px]" disabled={loading} onClick={() => handleLeaveGroup(myGroup.id)}>Leave group</button>}
            </>
          ) : (
            <>
              {createGroupAction && <div className="groups-mobile-create">{createGroupAction}</div>}
              {hasOpenGroups && (
                <button type="button" className="btn-secondary min-h-[44px]" disabled={loading} onClick={() => {
                  scrollToJoinFeedback.current = true;
                  void handleAutoAssign();
                }}>{loading ? 'Working…' : 'Auto-assign me'}</button>
              )}
              {!createGroupAction && hasJoinableGroups && <button type="button" className="btn-secondary min-h-[44px]" onClick={focusGroupSearch}>Find a group</button>}
            </>
          )}
        </div>
      </section>}
      {pendingGroupIds.length > 0 && <section className="ledger-panel p-4" id="pending-group-requests" aria-label="Your pending requests">
        <h2 ref={pendingRequestHeadingRef} tabIndex={-1} className="font-sans text-lg font-semibold">Your pending group requests</h2>
        <p className="mt-1 text-sm text-text-secondary">
          {isUserInGroup ? 'You stay in your current group while a request is under review.' : 'You can cancel a request while it’s under review.'}
        </p>
        <ul>{pendingGroupIds.map(groupId => {
          const targetGroup = localGroups.find(group => group.id === groupId);
          const requestType = groupId === userGroupId ? 'Leave' : isUserInGroup ? 'Transfer to' : 'Join';
          const showContact = !userGroupId && targetGroup && canShowLeaderContactInJoinContext(targetGroup, {
            isOwnGroup: false,
            isUserInGroup: !!userGroupId,
            isPending: true,
          });
          const ownRequest = ownRequests.find(item => item.groupId === groupId);
          const contact = leaderContacts[groupId];
          const contactLoaded = Object.prototype.hasOwnProperty.call(leaderContacts, groupId);
          return (
            <li key={groupId} className="py-2 border-t border-border-subtle first:border-t-0">
              <div className="font-medium break-words">
                {targetGroup ? `${requestType} ${targetGroup.name}` : 'Group request'} — Pending
              </div>
              {targetGroup && <div className="text-xs text-text-secondary">Leader: {targetGroup.leader}</div>}
              <div className="groups-request-actions">
                {showContact && (!contactLoaded ? (
                  <button type="button" className="btn-secondary" onClick={() => handleShowLeaderContact(groupId)}
                    disabled={loadingContactFor === groupId}>
                    {loadingContactFor === groupId ? 'Loading contact…' : 'Show leader contact'}
                  </button>
                ) : contact && (
                  <a href={`tel:${contact}`} className="btn-secondary">Call leader ({contact})</a>
                ))}
                {ownRequest && (
                  <button type="button" className="btn-secondary groups-cancel-request" disabled={loading}
                    onClick={() => { setJoinError(''); setJoinNotice(''); setLeaveTarget(null); setCancelTarget(ownRequest.id); }}>
                    <X size={14} aria-hidden="true" className="shrink-0" />
                    <span>Cancel request</span>
                  </button>
                )}
              </div>
              {showContact && contactLoaded && !contact && <p role="status" className="mt-2 text-xs text-text-secondary">No verified phone number available.</p>}
              {showContact && contactErrors[groupId] && <p role="status" className="mt-2 text-xs text-text-secondary">{contactErrors[groupId]}</p>}
            </li>
          );
        })}</ul>
      </section>}
      {cancelTarget && <section ref={exitConfirmationRef} tabIndex={-1} className="ledger-panel p-4" aria-label="Confirm request cancellation">
        <h2 className="text-lg font-semibold">Cancel this pending request?</h2>
        <p>{isUserInGroup ? 'Your current membership stays the same. ' : ''}You can submit a new request later.</p>
        <div className="flex flex-wrap gap-2 mt-3"><button type="button" className="btn-primary" style={{ minHeight: '44px' }} disabled={loading} onClick={() => void cancelOwnRequest()}>{loading ? 'Cancelling…' : 'Confirm cancellation'}</button><button type="button" className="btn-secondary" style={{ minHeight: '44px' }} disabled={loading} onClick={() => setCancelTarget(null)}>Keep request</button></div>
      </section>}
      {leaveTarget && <section ref={exitConfirmationRef} tabIndex={-1} className="ledger-panel p-4" aria-label="Confirm leaving group">
        <h2 className="text-lg font-semibold">Leave {localGroups.find(group => group.id === leaveTarget)?.name || 'this group'}?</h2>
        <p>You lose access to its member list and group submissions. Your course enrollment stays active. A leader with other members must transfer leadership first.</p>
        <div className="flex flex-wrap gap-2 mt-3"><button type="button" className="btn-primary" style={{ minHeight: '44px' }} disabled={loading} onClick={() => void confirmLeaveGroup()}>{loading ? 'Leaving…' : 'Confirm leave'}</button><button type="button" className="btn-secondary" style={{ minHeight: '44px' }} disabled={loading} onClick={() => setLeaveTarget(null)}>Stay in group</button></div>
      </section>}
      {joinNotice && <p ref={joinFeedbackRef} tabIndex={-1} role="status" className="ledger-panel group-action-feedback p-4">{joinNotice}</p>}
      {joinError && <p ref={joinFeedbackRef} tabIndex={-1} role="alert" className="ledger-panel group-action-feedback p-4">{joinError}</p>}
      {joinTarget && (
        <form className="ledger-panel p-5" onSubmit={event => { event.preventDefault(); void submitGroupJoin(joinTarget, joinReason.trim()); }}>
          <h2 className="text-lg font-semibold">{userGroupId ? 'Request a transfer to' : 'Request to join'} {joinTarget.name}</h2>
          <p className="text-sm text-text-secondary">
            {userGroupId
              ? 'You stay in your current group until the request is approved.'
              : `This group is closed and accepts join requests reviewed by ${joinTarget.leader} or a class representative.`}
          </p>
          {!userGroupId && currentUserId && canShowLeaderContactInJoinContext(joinTarget, {
            isOwnGroup: false,
            isUserInGroup: !!userGroupId,
            isPending: pendingGroupIds.includes(joinTarget.id),
          }) && (
            <div className="mt-3 p-3 rounded-md border border-border-subtle bg-bg-base">
              <div className="text-sm font-medium text-text-primary">Group leader: {joinTarget.leader}</div>
              <div style={{ marginTop: '0.35rem' }}>
                {Object.prototype.hasOwnProperty.call(leaderContacts, joinTarget.id) ? (
                  leaderContacts[joinTarget.id] ? (
                    <a href={`tel:${leaderContacts[joinTarget.id]}`} className="inline-flex items-center min-h-[44px]" style={{ fontSize: '0.875rem', color: 'var(--color-accent-teal)' }}>
                      Call leader ({leaderContacts[joinTarget.id]})
                    </a>
                  ) : (
                    <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>No verified phone number available</span>
                  )
                ) : (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ minHeight: '44px', fontSize: '0.8125rem' }}
                    onClick={() => handleShowLeaderContact(joinTarget.id)}
                    disabled={loadingContactFor === joinTarget.id}
                  >
                    {loadingContactFor === joinTarget.id ? 'Loading contact…' : 'Show leader contact'}
                  </button>
                )}
                {contactErrors[joinTarget.id] && (
                  <div role="status" style={{ fontSize: '0.8125rem', color: 'var(--color-danger)', marginTop: '0.25rem' }}>
                    {contactErrors[joinTarget.id]}
                  </div>
                )}
              </div>
            </div>
          )}
          <label className="flex flex-col gap-2 mt-3" htmlFor="group-join-reason">Reason for your request
            <textarea id="group-join-reason" className="input" style={{ fontSize: '1rem' }} value={joinReason} onChange={event => setJoinReason(event.target.value)} required maxLength={1000} rows={3} disabled={loading} autoFocus />
          </label>
          <div className="flex flex-wrap gap-2 mt-3">
            <button className="btn-primary" style={{ minHeight: '44px' }} type="submit" disabled={loading || !joinReason.trim()}>{loading ? 'Sending…' : 'Send request'}</button>
            <button className="btn-secondary" style={{ minHeight: '44px' }} type="button" disabled={loading} onClick={() => setJoinTarget(null)}>Cancel</button>
          </div>
        </form>
      )}
      <section className="ledger-panel groups-container-panel" id="browse-course-groups" aria-label="Course groups" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'visible' }} onClick={() => setOpenDropdownId(null)}>
        <div className="groups-section-header">
          <h2 className="font-sans text-lg font-semibold">Browse groups</h2>
          {isRep && (
            <div className="groups-section-tools">
              <button
                className="btn-secondary min-h-[44px] justify-center"
                onClick={handleExportExcel}
                disabled={loading}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
                Export Excel
              </button>
              <button
                className="btn-secondary min-h-[44px] justify-center"
                onClick={handleFetchUngrouped}
                disabled={loading}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                Assign ungrouped
              </button>
              <button
                type="button"
                className="btn-secondary min-h-[44px] min-w-[44px] justify-center px-2.5"
                onClick={() => setShowSettingsModal(true)}
                title="Group size rules"
                aria-label="Group size rules"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              </button>
            </div>
          )}
        </div>
        <div className="toolbar groups-toolbar">
          <div className="groups-filters">
            <div className="relative min-w-0">
              <svg style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input 
                ref={searchRef}
                aria-label="Search groups"
                type="search"
                placeholder="Search groups" 
                className="input"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ paddingLeft: '2.5rem', width: '100%', minHeight: '44px', fontSize: '1rem' }}
              />
            </div>
            
            <select 
              aria-label="Filter groups by status"
              className="select" 
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ minHeight: '44px', fontSize: '1rem' }}
            >
              <option value="all">Status</option>
              {studentView && <option value="open">Open groups</option>}
              <option value="FORMING">Forming</option>
              <option value="COMPLETE">Met minimum</option>
              <option value="INCOMPLETE">Incomplete</option>
              <option value="LOCKED">Locked</option>
            </select>

            {!studentView && !isUserInGroup && currentUserId && (
              <button 
                className="btn-primary"
                onClick={handleAutoAssign}
                disabled={loading}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
                Auto-assign me
              </button>
            )}
          </div>
        </div>

        {!studentView && <div className="table-responsive-wrapper groups-desktop-table" style={{ marginTop: '1rem', paddingBottom: '10rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '25%' }}>Group</th>
                <th style={{ width: '25%' }}>Leader</th>
                <th style={{ width: '20%' }}>Roll call</th>
                <th style={{ width: '15%' }}>Status</th>
                <th style={{ width: '15%', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredGroups.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
                    {localGroups.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-2">
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-text-muted opacity-50 mb-2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                        <p className="text-text-primary font-medium">No groups in this course yet.</p>
                        <p className="text-sm max-w-md mx-auto leading-relaxed">
                          If you're looking for your groups, check that you have the right course selected using the course switcher at the top right of the screen.
                        </p>
                      </div>
                    ) : (
                      "No groups match your current filters."
                    )}
                  </td>
                </tr>
              ) : (
                filteredGroups.map((group) => {
                  const groupRequests = pendingRequests.filter(r => (r.targetGroupId || r.groupId) === group.id);
                  const canManage = isRep || currentUserId === group.leaderId;
                  const isOwnGroup = userGroupId === group.id;
                  const isPendingRequest = pendingGroupIds.includes(group.id);
                  const isOverCapacity = group.membersCount > group.capacity;
                  const discoveryBadges = getGroupDiscoveryBadges(group, { isOwnGroup, isPending: isPendingRequest });
                  const isFull = group.membersCount + (group.reservedPlaces || 0) >= group.capacity;

                  return (
                    <tr key={group.id} className={isOwnGroup ? 'highlight-row' : ''}>
                      <td data-label="Group" style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <span className="font-display" style={{ overflowWrap: 'break-word' }}>{group.name}</span>
                          {group.sequenceNumber && group.name !== `Group ${group.sequenceNumber}` && <span className="text-xs text-text-muted">Group {group.sequenceNumber}</span>}
                          {isOwnGroup && (
                            <a href={offeringId ? `/groups/mine?offering=${encodeURIComponent(offeringId)}` : '/groups/mine'} className="leader-tag" style={{ color: 'var(--color-accent-teal)', background: 'var(--color-accent-teal-bg)', textDecoration: 'none' }}>
                              Your group
                            </a>
                          )}
                          {isPendingRequest && <span className="badge badge-warning">Request pending</span>}
                          {isFull && !(group.isLocked || group.status === 'LOCKED') && <span className="badge badge-warning">Full</span>}
                          
                          {isOverCapacity && (
                            <span 
                              className="badge badge-danger" 
                              style={{ 
                                display: 'inline-flex', 
                                alignItems: 'center', 
                                gap: '0.25rem',
                                color: 'var(--color-danger)', 
                                background: 'var(--color-danger-bg)', 
                                border: '1px solid var(--color-danger)',
                                fontSize: '0.6875rem'
                              }}
                              title={`Exceeds restriction: Group has ${group.membersCount} members, exceeding max limit of ${group.capacity}`}
                            >
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                              <span>Over limit</span>
                            </span>
                          )}

                          {canManage ? (
                            <button 
                              onClick={(e) => handleToggleOpen(group.id, group.isOpen, e)}
                              disabled={loading}
                              className={`badge ${group.isOpen ? 'badge-primary' : 'badge-subtle'}`}
                              style={{ cursor: 'pointer', border: 'none', background: group.isOpen ? 'var(--color-primary-transparent)' : 'rgba(255,255,255,0.05)' }}
                              title="Click to toggle group open/closed"
                            >
                              {group.isOpen ? 'Open' : 'Closed · Request only'}
                            </button>
                          ) : (
                            discoveryBadges
                              .filter(b => b.label === 'Open' || b.label === 'Closed · Request only')
                              .map(b => (
                                <span key={b.label} className={`badge ${b.badgeClass}`}>
                                  {b.label}
                                </span>
                              ))
                          )}

                          {canManage && groupRequests.length > 0 && (
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                setShowRequestsFor(group.id);
                              }}
                              className="badge badge-warning"
                              style={{ cursor: 'pointer', border: 'none', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                            >
                              <span>{groupRequests.length} request{groupRequests.length !== 1 ? 's' : ''}</span>
                            </button>
                          )}
                        </div>
                      </td>
                      <td data-label="Leader" style={{ color: 'var(--color-text-primary)' }}>
                        <div style={{ fontWeight: 500, overflowWrap: 'break-word' }}>{group.leader}</div>
                      </td>
                      <td data-label="Roll call">
                        <div className="roster-dots">
                          {Array.from({ length: Math.max(group.capacity, group.membersCount) }).map((_, i) => {
                            const isExtra = i >= group.capacity;
                            const isFilled = i < group.membersCount;
                            return (
                              <span
                                key={i}
                                className={`roster-dot ${isFilled ? `filled ${isExtra ? 'danger' : (group.membersCount >= (minGroupSize || 1) ? 'complete' : '')}` : ''}`}
                                style={isExtra && isFilled ? { background: 'var(--color-danger)', borderColor: 'var(--color-danger)' } : undefined}
                                title={isExtra ? `Extra member #${i + 1} (exceeds max capacity of ${group.capacity})` : undefined}
                              />
                            );
                          })}
                          <span style={{ fontSize: '0.75rem', color: isOverCapacity ? 'var(--color-danger)' : 'var(--color-text-secondary)', marginLeft: '0.375rem', fontFamily: 'var(--font-mono)', fontWeight: isOverCapacity ? 700 : 400, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }} title={isOverCapacity ? "Exceeds max restriction limit" : undefined}>
                            {group.membersCount}/{group.capacity}
                            {isOverCapacity && (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--color-danger)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                            )}
                          </span>
                        </div>
                      </td>
                      <td data-label="Status">
                        {isOverCapacity ? (
                          <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }} title={`Exceeds max capacity restriction (${group.membersCount}/${group.capacity})`}>
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                            Over limit
                          </span>
                        ) : (
                          <>
                            {group.status === 'COMPLETE' && <span className="badge badge-success">Met minimum</span>}
                            {group.status === 'FORMING' && <span className="badge badge-primary">Forming</span>}
                            {group.status === 'INCOMPLETE' && <span className="badge badge-warning">Incomplete</span>}
                            {(group.isLocked || group.status === 'LOCKED') && <span className="badge badge-subtle">Locked</span>}
                          </>
                        )}
                      </td>
                      <td data-label="Actions" style={{ textAlign: 'right', position: 'relative' }}>
                        {currentUserId && group.membersCount + (group.reservedPlaces || 0) < group.capacity && !group.isLocked && group.status !== 'LOCKED' && !isOwnGroup && (
                          <button 
                            className="btn-secondary"
                            style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', marginRight: '0.5rem' }}
                            onClick={(e) => handleJoinGroup(group.id, e, group.isOpen)}
                            disabled={loading || pendingGroupIds.includes(group.id)}
                          >
                            {pendingGroupIds.includes(group.id) ? 'Request pending' : !isUserInGroup ? (group.isOpen ? 'Join' : 'Request to join') : 'Request transfer'}
                          </button>
                        )}
                        
                        {isOwnGroup && currentUserId && (
                          <button 
                            className="btn-ghost"
                            style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', marginRight: '0.5rem', color: 'var(--color-error)' }}
                            onClick={() => handleLeaveGroup(group.id)}
                            disabled={loading}
                          >
                            Leave group
                          </button>
                        )}

                        {canManage && (
                          <>
                            <button 
                              className="btn-ghost" 
                              aria-label={`Actions for ${group.name}`}
                              style={{ padding: '0.4rem', color: 'var(--color-text-muted)' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                groupActionsRef.current = e.currentTarget;
                                if (openDropdownId === group.id) {
                                  setOpenDropdownId(null);
                                  setDropdownPos(null);
                                } else {
                                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                  const estimatedMenuHeight = 220;
                                  const spaceBelow = window.innerHeight - rect.bottom;
                                  const openUpward = spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight;
                                  // Right-align menu with button, clamped so it never leaves the viewport
                                  const rawLeft = rect.right - MENU_WIDTH;
                                  const clampedLeft = Math.max(8, Math.min(rawLeft, window.innerWidth - MENU_WIDTH - 8));
                                  setDropdownPos({
                                    top: openUpward ? undefined : rect.bottom + 4,
                                    bottom: openUpward ? window.innerHeight - rect.top + 4 : undefined,
                                    left: clampedLeft,
                                  });
                                  setOpenDropdownId(group.id);
                                }
                              }}
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>}

        <div className={studentView ? 'groups-discovery-list' : 'groups-mobile-list'}>
          {(studentView ? browseGroups : filteredGroups).length === 0 ? (
            studentView ? (
              <div className="ledger-panel p-4 text-sm" role="status">
                {localGroups.length === 0 ? 'No groups in this course yet.'
                  : localGroups.every(group => group.id === userGroupId) ? 'There are no other groups in this course yet.'
                  : 'No groups match your filters.'}
                {(searchTerm || statusFilter !== 'all') && <button type="button" className="btn-ghost min-h-[44px] ml-1" onClick={() => { setSearchTerm(''); setStatusFilter('all'); }}>Clear filters</button>}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
                {localGroups.length === 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ opacity: 0.4, marginBottom: '0.5rem' }}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                    <p style={{ fontWeight: 500 }}>No groups in this course yet.</p>
                    <p style={{ fontSize: '0.8125rem', maxWidth: '280px', lineHeight: 1.5, color: 'var(--color-text-muted)' }}>
                      Check that you have the right course selected using the switcher above.
                    </p>
                  </div>
                ) : 'No groups match your current filters.'}
              </div>
            )
          ) : (studentView ? browseGroups : filteredGroups).map((group) => {
            const groupRequests = pendingRequests.filter(r => (r.targetGroupId || r.groupId) === group.id);
            const canManage = isRep || currentUserId === group.leaderId;
            const isOwnGroup = userGroupId === group.id;
            const isPendingRequest = pendingGroupIds.includes(group.id);
            const isFull = group.membersCount + (group.reservedPlaces || 0) >= group.capacity;
            const isOverCapacity = group.membersCount > group.capacity;
            const discoveryBadges = getGroupDiscoveryBadges(group, { isOwnGroup, isPending: isPendingRequest });

            if (studentView && currentUserId !== group.leaderId) {
              const availability = groupAvailability(group);
              const spots = group.capacity - group.membersCount - (group.reservedPlaces ?? 0);
              const availabilityLabel = {
                open: `${spots} open ${spots === 1 ? 'spot' : 'spots'}`,
                request: 'Request only',
                full: 'Full',
                locked: 'Locked',
              }[availability];
              const canRequest = currentUserId && !isPendingRequest && (availability === 'open' || availability === 'request');
              const warning = availability === 'open' ? joinWarning : null;
              const warningId = `join-warning-${group.id}`;
              const rowContent = (
                <>
                  <ChevronDown size={16} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-semibold break-words">{group.name}</span>
                    <span className="block text-xs text-text-secondary">
                      {group.membersCount} of {group.capacity} members
                      {group.status === 'COMPLETE' && <span className="groups-summary-minimum"> · Met minimum</span>}
                    </span>
                  </span>
                  <GroupRollCall group={group} minGroupSize={minGroupSize ?? 1} />
                  <span className={`badge ${isPendingRequest ? 'badge-warning' : availability === 'open' ? 'badge-success' : 'badge-subtle'}`}>
                    {isPendingRequest ? 'Request pending' : availabilityLabel}
                  </span>
                </>
              );

              return (
                <details className="ledger-panel group-discovery-row" key={`${group.id}:${isPendingRequest}`}>
                  <summary className="group-discovery-summary">{rowContent}</summary>
                  <div className="group-discovery-details">
                    <div className="min-w-0">
                      {isPendingRequest ? (
                        <p className="text-sm text-text-secondary">Your request is awaiting review.</p>
                      ) : (
                        <p className="group-discovery-leader">
                          <span className="badge badge-subtle">Group leader</span>
                          <span className="text-sm font-semibold break-words">{group.leader}</span>
                        </p>
                      )}
                      {!isPendingRequest && group.roster && (
                        <ul className="group-discovery-roster" aria-label="Group members">
                          {group.roster.filter(member => member.id !== group.leaderId).map(member => (
                            <li key={member.id}>{member.name}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {isPendingRequest && (
                      <button type="button" className="btn-secondary group-discovery-action"
                        onClick={() => pendingRequestHeadingRef.current?.focus()}>
                        Go to pending requests
                      </button>
                    )}
                    {canRequest && (
                      <div className={warning ? 'group-discovery-action group-discovery-action-with-warning' : 'group-discovery-action'}>
                        <button type="button"
                          className={isUserInGroup || warning ? 'btn-secondary' : 'btn-primary'}
                          aria-describedby={warning ? warningId : undefined}
                          disabled={loading} onClick={event => {
                            scrollToJoinFeedback.current = true;
                            handleJoinGroup(group.id, event, group.isOpen);
                          }}>
                          {isUserInGroup ? 'Request transfer' : availability === 'open' ? 'Join group' : 'Request to join'}
                        </button>
                        {warning && <p id={warningId} className="group-discovery-join-warning">{warning}</p>}
                      </div>
                    )}
                  </div>
                </details>
              );
            }

            return (
              <div
                key={group.id}
                style={{
                  background: 'var(--color-bg-surface)',
                  border: `1px solid ${isOwnGroup ? 'var(--color-primary)' : isOverCapacity ? 'var(--color-danger)' : 'var(--border-strong)'}`,
                  borderRadius: '10px',
                  overflow: 'hidden',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                }}
              >
                {/* Card header row */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-rule)', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', minWidth: 0 }}>
                    <span className="font-display" style={{ fontWeight: 600, fontSize: '0.9375rem', overflowWrap: 'break-word' }}>{group.name}</span>
                    {group.sequenceNumber && group.name !== `Group ${group.sequenceNumber}` && <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Group {group.sequenceNumber}</span>}
                    {isOwnGroup && (
                      <a href={offeringId ? `/groups/mine?offering=${encodeURIComponent(offeringId)}` : '/groups/mine'} className="leader-tag" style={{ color: 'var(--color-accent-teal)', background: 'var(--color-accent-teal-bg)', textDecoration: 'none', fontSize: '0.6875rem' }}>
                        Your group
                      </a>
                    )}
                    {isPendingRequest && <span className="badge badge-warning">Request pending</span>}
                    {isFull && !(group.isLocked || group.status === 'LOCKED') && <span className="badge badge-warning">Full</span>}
                    {isOverCapacity && (
                      <span 
                        className="badge badge-danger" 
                        style={{ 
                          color: 'var(--color-danger)', 
                          background: 'var(--color-danger-bg)', 
                          border: '1px solid var(--color-danger)',
                          fontSize: '0.6875rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem'
                        }}
                        title={`Exceeds max restriction of ${group.capacity}`}
                      >
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                        <span>Over limit</span>
                      </span>
                    )}
                    {canManage ? (
                      <button
                        onClick={(e) => handleToggleOpen(group.id, group.isOpen, e)}
                        disabled={loading}
                        className={`badge ${group.isOpen ? 'badge-primary' : 'badge-subtle'}`}
                        style={{ cursor: 'pointer', border: 'none', background: group.isOpen ? 'var(--color-primary-transparent)' : undefined }}
                        title="Click to toggle open/closed"
                      >
                        {group.isOpen ? 'Open' : 'Closed · Request only'}
                      </button>
                    ) : (
                      discoveryBadges
                        .filter(b => b.label === 'Open' || b.label === 'Closed · Request only')
                        .map(b => (
                          <span key={b.label} className={`badge ${b.badgeClass}`}>
                            {b.label}
                          </span>
                        ))
                    )}
                    {canManage && groupRequests.length > 0 && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setShowRequestsFor(group.id); }}
                        className="badge badge-warning"
                        style={{ cursor: 'pointer', border: 'none' }}
                      >
                        {groupRequests.length} request{groupRequests.length !== 1 ? 's' : ''}
                      </button>
                    )}
                  </div>
                  {canManage && (
                    <button
                      className="btn-ghost"
                      aria-label={`Actions for ${group.name}`}
                      style={{ padding: '0.4rem', minWidth: '44px', minHeight: '44px', color: 'var(--color-text-muted)', flexShrink: 0 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        groupActionsRef.current = e.currentTarget;
                        if (openDropdownId === group.id) {
                          setOpenDropdownId(null); setDropdownPos(null);
                        } else {
                          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          const estimatedMenuHeight = 220;
                          const spaceBelow = window.innerHeight - rect.bottom;
                          const openUpward = spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight;
                          const rawLeft = rect.right - MENU_WIDTH;
                          const clampedLeft = Math.max(8, Math.min(rawLeft, window.innerWidth - MENU_WIDTH - 8));
                          setDropdownPos({ top: openUpward ? undefined : rect.bottom + 4, bottom: openUpward ? window.innerHeight - rect.top + 4 : undefined, left: clampedLeft });
                          setOpenDropdownId(group.id);
                        }
                      }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
                    </button>
                  )}
                </div>

                {/* Leader row */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.625rem 1rem', borderBottom: '1px solid var(--border-rule)', gap: '0.75rem' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.625rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-text-muted)' }}>Leader</span>
                  <div style={{ textAlign: 'right', minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: '0.875rem', overflowWrap: 'break-word' }}>{group.leader}</div>
                  </div>
                </div>

                {/* Roll call row */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.625rem 1rem', borderBottom: '1px solid var(--border-rule)' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.625rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-text-muted)' }}>Roll call</span>
                  <div className="roster-dots">
                    {Array.from({ length: Math.max(group.capacity, group.membersCount) }).map((_, i) => {
                      const isExtra = i >= group.capacity;
                      const isFilled = i < group.membersCount;
                      return (
                        <span key={i} className={`roster-dot ${isFilled ? `filled ${isExtra ? 'danger' : (group.membersCount >= (minGroupSize || 1) ? 'complete' : '')}` : ''}`} style={isExtra && isFilled ? { background: 'var(--color-danger)', borderColor: 'var(--color-danger)' } : undefined} />
                      );
                    })}
                    <span style={{ fontSize: '0.75rem', color: isOverCapacity ? 'var(--color-danger)' : 'var(--color-text-secondary)', marginLeft: '0.375rem', fontFamily: 'var(--font-mono)', fontWeight: isOverCapacity ? 700 : 400, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }} title={isOverCapacity ? "Exceeds max restriction limit" : undefined}>
                      {group.membersCount}/{group.capacity}
                      {isOverCapacity && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--color-danger)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                      )}
                    </span>
                  </div>
                </div>

                {/* Status + Actions row */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.625rem 1rem' }}>
                  <div>
                    {isOverCapacity ? (
                      <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                        Over limit
                      </span>
                    ) : (
                      <>
                        {group.status === 'COMPLETE' && <span className="badge badge-success">Met minimum</span>}
                        {group.status === 'FORMING' && <span className="badge badge-primary">Forming</span>}
                        {group.status === 'INCOMPLETE' && <span className="badge badge-warning">Incomplete</span>}
                        {(group.isLocked || group.status === 'LOCKED') && <span className="badge badge-subtle">Locked</span>}
                      </>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {currentUserId && group.membersCount + (group.reservedPlaces || 0) < group.capacity && !group.isLocked && group.status !== 'LOCKED' && !isOwnGroup && (
                      <button
                        className="btn-secondary"
                        style={{ padding: '0.45rem 0.75rem', minHeight: '44px', fontSize: '0.8125rem' }}
                        onClick={(e) => handleJoinGroup(group.id, e, group.isOpen)}
                        disabled={loading || pendingGroupIds.includes(group.id)}
                      >
                        {pendingGroupIds.includes(group.id) ? 'Request pending' : !isUserInGroup ? (group.isOpen ? 'Join' : 'Request to join') : 'Request transfer'}
                      </button>
                    )}
                    {isOwnGroup && currentUserId && (
                      <button
                        className="btn-ghost"
                        style={{ padding: '0.45rem 0.75rem', minHeight: '44px', fontSize: '0.8125rem', color: 'var(--color-error)' }}
                        onClick={() => handleLeaveGroup(group.id)}
                        disabled={loading}
                      >
                        Leave
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Portal dropdown — renders outside table so it's never clipped */}
      {openDropdownId && dropdownPos && (() => {
        const group = localGroups.find(g => g.id === openDropdownId);
        if (!group) return null;
        const groupRequests = pendingRequests.filter(r => (r.targetGroupId || r.groupId) === group.id);
        
        if (typeof document === 'undefined') return null;

        return createPortal(
          <div
            style={{
              position: 'fixed',
              top: dropdownPos.top,
              bottom: dropdownPos.bottom,
              left: dropdownPos.left,
              width: MENU_WIDTH,
              background: 'var(--color-bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '8px',
              padding: '0.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.25rem',
              boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.4), 0 4px 6px -2px rgba(0, 0, 0, 0.2)',
              zIndex: 9999,
              minWidth: '175px',
              textAlign: 'left',
            }}
            onClick={e => e.stopPropagation()}
          >
            {groupRequests.length > 0 && (
              <button className="btn-ghost" style={{ padding: '0.5rem', fontSize: '0.8125rem', justifyContent: 'flex-start', color: 'var(--color-primary)' }}
                onClick={() => { setShowRequestsFor(group.id); setOpenDropdownId(null); setDropdownPos(null); }}>
                View join requests
              </button>
            )}
            <button className="btn-ghost" style={{ padding: '0.5rem', fontSize: '0.8125rem', justifyContent: 'flex-start' }}
              onClick={() => { handleFetchMembers(group.id, 'view'); setOpenDropdownId(null); setDropdownPos(null); }}>
              View members
            </button>
            <button className="btn-ghost" style={{ padding: '0.5rem', fontSize: '0.8125rem', justifyContent: 'flex-start' }}
              onClick={() => { handleFetchMembers(group.id, 'transfer'); setOpenDropdownId(null); setDropdownPos(null); }}>
              Transfer leadership
            </button>
            {!group.isLocked && group.status !== 'LOCKED' && group.membersCount + (group.reservedPlaces || 0) < group.capacity && (
              <>
                <button type="button" className="btn-ghost" style={{ padding: '0.5rem', fontSize: '0.8125rem', justifyContent: 'flex-start' }}
                  onClick={() => { setAddMemberGroupId(group.id); setOpenDropdownId(null); setDropdownPos(null); }}>
                  Add member by ID
                </button>
                <button type="button" className="btn-ghost" style={{ padding: '0.5rem', fontSize: '0.8125rem', justifyContent: 'flex-start' }}
                  onClick={() => { setShowReserveSpot(group.id); setOpenDropdownId(null); setDropdownPos(null); }}>
                  Reserve spot
                </button>
              </>
            )}
            {isRep && !group.isLocked && group.status !== 'LOCKED' && (
              <button type="button" className="btn-ghost" style={{ padding: '0.5rem', fontSize: '0.8125rem', justifyContent: 'flex-start', color: 'var(--color-warning)' }}
                onClick={() => { setPendingLockGroupId(group.id); setOpenDropdownId(null); setDropdownPos(null); }}>
                Lock group
              </button>
            )}
            {isRep && (
              <button type="button" className="btn-ghost" style={{ padding: '0.5rem', fontSize: '0.8125rem', justifyContent: 'flex-start', color: 'var(--color-danger)' }}
                onClick={() => { setArchiveNotice(''); setArchiveError(''); setArchiveTarget(group); setOpenDropdownId(null); setDropdownPos(null); }}>
                Archive group
              </button>
            )}
          </div>,
          document.body
        );
      })()}

      <Modal
        open={showRequestsFor !== null}
        onOpenChange={open => { if (!open && !loading) setShowRequestsFor(null); }}
        title="Pending join requests"
        className="max-w-lg"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '60vh', overflowY: 'auto' }}>
          {pendingRequests.filter(r => (r.targetGroupId || r.groupId) === showRequestsFor).map(req => (
            <div key={req.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem', background: 'rgba(255,255,255,0.03)', borderRadius: '8px', border: '1px solid var(--border-subtle)', flexWrap: 'wrap', gap: '1rem' }}>
              <div style={{ flex: '1 1 200px' }}>
                <div style={{ fontWeight: 500, color: 'var(--color-text-primary)' }}>{req.studentName}</div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                  {req.studentNumber || 'Student number unavailable'}
                </div>
                {req.reason && <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: '0.25rem', fontStyle: 'italic' }}>"{req.reason}"</div>}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ padding: '0.4rem 0.75rem', fontSize: '0.8125rem' }}
                  onClick={() => handleProcessRequest(req.id, 'REJECTED')}
                  disabled={loading}
                >
                  Reject
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: '0.4rem 0.75rem', fontSize: '0.8125rem' }}
                  onClick={() => handleProcessRequest(req.id, 'APPROVED')}
                  disabled={loading}
                >
                  Approve
                </button>
              </div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: '1.5rem', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-secondary" onClick={() => setShowRequestsFor(null)}>Close</button>
        </div>
      </Modal>

      <Modal
        open={showRenameGroup !== null}
        onOpenChange={open => { if (!open && !loading) setShowRenameGroup(null); }}
        title="Rename group"
        className="max-w-md"
      >
        <form onSubmit={handleRenameSubmit}>
          <div style={{ marginBottom: '1rem' }}>
            <label htmlFor="rename-group-name" className="label">New group name</label>
            <input
              id="rename-group-name"
              type="text"
              className="input"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              autoFocus
              required
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button type="button" className="btn-secondary" onClick={() => setShowRenameGroup(null)} disabled={loading}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={loading}>Save</button>
          </div>
        </form>
      </Modal>

      {(() => {
        const activeGroup = groups.find(g => g.id === showMembersGroup);
        const canManageActiveGroup = !!(activeGroup && (isRep || currentUserId === activeGroup.leaderId));
        return (
          <Modal
            open={showMembersGroup !== null}
            onOpenChange={open => { if (!open && !pendingRemoveMember && !loading) setShowMembersGroup(null); }}
            title="Group members"
            description={activeGroup?.name}
            className="max-w-md"
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.5rem' }}>
              {groupMembers.map(m => (
                <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem', background: 'rgba(255,255,255,0.02)', borderRadius: '8px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{ color: 'var(--color-text-primary)' }}>{m.fullName}</span>
                    <span style={{ color: 'var(--color-text-muted)', fontSize: '0.8125rem' }}>
                      {m.studentNumber}{m.phoneNumber ? ` · ${m.phoneNumber}` : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    {m.isLeader ? (
                      <span className="badge badge-primary">Leader</span>
                    ) : (
                      canManageActiveGroup && showMembersGroup && (
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: '0.25rem', color: 'var(--color-error)' }}
                          onClick={() => setPendingRemoveMember({ groupId: showMembersGroup, memberId: m.id })}
                          disabled={loading}
                          title="Remove member"
                          aria-label={`Remove ${m.fullName}`}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-secondary" onClick={() => setShowMembersGroup(null)}>Close</button>
            </div>
          </Modal>
        );
      })()}

      <Modal
        open={showTransferLeadership !== null}
        onOpenChange={open => { if (!open && !loading) setShowTransferLeadership(null); }}
        title="Transfer leadership"
        description="Select a member to transfer leadership to"
        className="max-w-md"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.5rem' }}>
          {groupMembers.filter(m => !m.isLeader).length === 0 ? (
            <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>No other members to transfer to.</div>
          ) : (
            groupMembers.filter(m => !m.isLeader).map(m => (
              <button
                type="button"
                key={m.id}
                className="btn-ghost"
                style={{ justifyContent: 'flex-start', padding: '0.75rem', border: '1px solid var(--border-subtle)' }}
                onClick={() => handleTransferLeadership(m.id)}
                disabled={loading}
              >
                {m.fullName} ({m.studentNumber})
              </button>
            ))
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-secondary" onClick={() => setShowTransferLeadership(null)} disabled={loading}>Cancel</button>
        </div>
      </Modal>

      <Modal
        open={showReserveSpot !== null}
        onOpenChange={open => { if (!open && !loading) setShowReserveSpot(null); }}
        title="Reserve spot"
        description="Reserve a spot for a student who has not joined Talora yet."
        className="max-w-md"
      >
        <form onSubmit={handleReserveSubmit}>
          <div style={{ marginBottom: '1rem' }}>
            <label htmlFor="reserve-student-number" className="label">Student number</label>
            <input
              id="reserve-student-number"
              type="text"
              className="input"
              value={reserveStudentNumber}
              onChange={(e) => setReserveStudentNumber(e.target.value)}
              autoFocus
              required
              placeholder="e.g. 2400701234"
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button type="button" className="btn-secondary" onClick={() => setShowReserveSpot(null)} disabled={loading}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={loading}>Reserve</button>
          </div>
        </form>
      </Modal>

      {showSettingsModal && offeringId && (
        <ClassSettingsModal
          offeringId={offeringId}
          currentMin={minGroupSize || 1}
          currentMax={maxGroupSize || 5}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {showUngrouped && (
        <AssignUngroupedDnD
          ungroupedStudents={ungroupedStudents}
          groups={localGroups.filter(g => !g.isLocked && g.status !== 'LOCKED')}
          loading={loading}
          onClose={() => {
            if (!confirmBulkAutoAssign) setShowUngrouped(false);
          }}
          onBulkAssign={() => setConfirmBulkAutoAssign(true)}
          onAssign={async (studentId, groupId) => {
            await handleForceAssign(studentId, groupId);
          }}
        />
      )}

      <PromptModal
        isOpen={addMemberGroupId !== null}
        onClose={() => setAddMemberGroupId(null)}
        onSubmit={(studentNumber) => {
          if (addMemberGroupId) void handleAddByStudentNumber(addMemberGroupId, studentNumber);
        }}
        title="Add member by student number"
        description="Add an enrolled student from this offering directly to the group."
        inputLabel="Student number"
        placeholder="e.g. 2400701234"
        submitText="Add member"
      />

      <ConfirmModal
        isOpen={confirmBulkAutoAssign}
        onClose={() => setConfirmBulkAutoAssign(false)}
        onConfirm={() => void handleBulkAutoAssign()}
        title="Auto-assign all ungrouped students?"
        description="All ungrouped students in this offering will be distributed into available open groups. This action cannot be undone."
        confirmText="Auto-assign all"
        destructive
      />

      <ConfirmModal
        isOpen={pendingRemoveMember !== null}
        onClose={() => setPendingRemoveMember(null)}
        onConfirm={() => {
          if (pendingRemoveMember) {
            void handleRemoveMember(pendingRemoveMember.groupId, pendingRemoveMember.memberId);
          }
        }}
        title="Remove member from group?"
        description="They will lose access to this group's submissions and member list, while keeping their course enrollment."
        confirmText="Remove member"
        destructive
      />

      <ConfirmModal
        isOpen={pendingLockGroupId !== null}
        onClose={() => setPendingLockGroupId(null)}
        onConfirm={() => {
          if (pendingLockGroupId) void handleLockGroup(pendingLockGroupId);
        }}
        title="Lock this group?"
        description="Students will no longer be able to join or request to join while it is locked."
        confirmText="Lock group"
        destructive
      />
    </>
  );
}
