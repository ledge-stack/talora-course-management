export async function cancelPendingGroupRequest(requestId: string) {
  const response = await fetch(`/api/v1/group-change-requests/${encodeURIComponent(requestId)}`, { method: 'DELETE' });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.status !== 'CANCELLED') {
    throw new Error(result.error || 'Could not cancel the request. Reload and try again.');
  }
}

export async function loadPendingGroupLeaderContact(groupId: string): Promise<string | null> {
  const response = await fetch(`/api/v1/groups/${encodeURIComponent(groupId)}/contact`);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Could not load leader contact.');
  return result.data?.phoneNumber || null;
}
