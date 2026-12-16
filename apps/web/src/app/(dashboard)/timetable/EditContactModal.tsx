'use client';

import React, { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';

interface CourseUnitInfo {
  id: string;
  title: string;
  lecturerName?: string | null;
  lecturerEmail?: string | null;
  lecturerPhone?: string | null;
}

export default function EditContactModal({
  unit,
  onClose,
}: {
  unit: CourseUnitInfo;
  onClose: () => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const nameId = useId();
  const emailId = useId();
  const phoneId = useId();
  const [title, setTitle] = useState(unit.title || '');
  const [lecturerName, setLecturerName] = useState(unit.lecturerName || '');
  const [lecturerEmail, setLecturerEmail] = useState(unit.lecturerEmail || '');
  const [lecturerPhone, setLecturerPhone] = useState(unit.lecturerPhone || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch(`/api/v1/course-units/${unit.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          lecturerName: lecturerName || null,
          lecturerEmail: lecturerEmail || null,
          lecturerPhone: lecturerPhone || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to update course details');
      }

      router.refresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update course details');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !loading) onClose(); }}>
      <DialogContent size="md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Edit course information</DialogTitle>
        </DialogHeader>

        {error && (
          <Alert role="alert" variant="destructive" className="mb-4">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={titleId}>Course Title</Label>
            <Input
              id={titleId}
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor={nameId}>Lecturer Name (Optional)</Label>
            <Input
              id={nameId}
              type="text"
              value={lecturerName}
              onChange={e => setLecturerName(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor={emailId}>Lecturer Email (Optional)</Label>
            <Input
              id={emailId}
              type="email"
              value={lecturerEmail}
              onChange={e => setLecturerEmail(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor={phoneId}>Lecturer Phone (Optional)</Label>
            <Input
              id={phoneId}
              type="text"
              value={lecturerPhone}
              onChange={e => setLecturerPhone(e.target.value)}
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary" className="w-full sm:w-auto" disabled={loading}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" className="w-full sm:w-auto" disabled={loading}>
              {loading ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
