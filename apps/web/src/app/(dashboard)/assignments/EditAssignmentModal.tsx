'use client';

import React, { useState } from 'react';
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
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Alert, AlertDescription } from '@/components/ui/alert';

interface AssignmentItem {
  id: string;
  title: string;
  description: string | null;
  type: string;
  rawDueDate: string;
}

export default function EditAssignmentModal({ assignment, onClose }: { assignment: AssignmentItem; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(assignment.title);
  const [description, setDescription] = useState(assignment.description || '');

  const d = new Date(assignment.rawDueDate);
  const localIso = !isNaN(d.getTime())
    ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : '';

  const [dueDate, setDueDate] = useState(localIso);
  const [type, setType] = useState(assignment.type);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch(`/api/v1/assignments/${assignment.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description: description || null,
          type,
          dueDate: new Date(dueDate).toISOString(),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to update assignment');
      }

      router.refresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update assignment');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !loading) onClose(); }}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Edit assignment</DialogTitle>
        </DialogHeader>

        {error && (
          <Alert role="alert" variant="destructive" className="mb-4">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="edit-assignment-type">Type</Label>
              <NativeSelect
                id="edit-assignment-type"
                value={type}
                onChange={e => setType(e.target.value)}
                required
              >
                <option value="HOMEWORK">Homework</option>
                <option value="PROJECT">Project</option>
                <option value="QUIZ">Quiz</option>
                <option value="EXAM">Exam</option>
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="edit-assignment-due">Due date &amp; time</Label>
              <Input
                id="edit-assignment-due"
                type="datetime-local"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-assignment-title">Title</Label>
            <Input
              id="edit-assignment-title"
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Midterm report"
              required
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-assignment-instructions">Instructions</Label>
            <Textarea
              id="edit-assignment-instructions"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Provide instructions or a link to the specification"
              rows={4}
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary" className="w-full sm:w-auto" disabled={loading}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" className="w-full sm:w-auto" disabled={loading}>
              {loading ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
