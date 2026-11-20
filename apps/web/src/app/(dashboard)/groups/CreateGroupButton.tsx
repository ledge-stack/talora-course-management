'use client';

import React, { useState } from 'react';
import CreateGroupModal from './CreateGroupModal';

export default function CreateGroupButton({
  offeringId,
  disabled,
  nextGroupSequence,
  offeringLabel,
}: {
  offeringId: string;
  disabled?: boolean;
  nextGroupSequence?: number;
  offeringLabel?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="btn-primary"
        onClick={() => setIsOpen(true)}
        disabled={disabled}
        style={{
          minHeight: '44px',
          opacity: disabled ? 0.5 : 1,
          cursor: disabled ? 'not-allowed' : 'pointer',
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
        Create group
      </button>

      {isOpen && (
        <CreateGroupModal
          offeringId={offeringId}
          nextGroupSequence={nextGroupSequence}
          offeringLabel={offeringLabel}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  );
}
