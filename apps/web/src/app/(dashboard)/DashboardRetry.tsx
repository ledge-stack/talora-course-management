'use client';

import { useRouter } from 'next/navigation';

export default function DashboardRetry() {
  const router = useRouter();
  return <button type="button" className="btn-primary" onClick={() => router.refresh()}>
    Try again
  </button>;
}
