import React from 'react';
import { RepInviteClaimClient } from '@/components/rep-invites/RepInviteClaimClient';

export default async function RepInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <RepInviteClaimClient token={decodeURIComponent(token)} />;
}
