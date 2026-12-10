import Link from 'next/link';

export default function ManagementLinks({ isRep, isAdmin }: { isRep: boolean; isAdmin: boolean }) {
  if (!isRep && !isAdmin) return null;
  return (
    <nav aria-label="Management workspaces" className="study-course-nav">
      {isRep && <Link href="/class-rep">Class rep tools</Link>}
      {isAdmin && <Link href="/admin">Admin tools</Link>}
    </nav>
  );
}
