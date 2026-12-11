'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

export default function ManagedCourseSelect({ options, selectedId }: {
  options: { id: string; label: string }[];
  selectedId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className="study-panel study-rep-select">
      <label htmlFor="managed-course">Course to manage</label>
      <select id="managed-course" className="input study-management-select" value={selectedId} aria-disabled={pending}
        onChange={event => {
          if (pending) return;
          const id = event.target.value;
          startTransition(() => router.push(`/class-rep?offering=${encodeURIComponent(id)}`, { scroll: false }));
        }}>
        {options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      <span className="sr-only" role="status">{pending ? 'Loading selected course' : ''}</span>
    </div>
  );
}
