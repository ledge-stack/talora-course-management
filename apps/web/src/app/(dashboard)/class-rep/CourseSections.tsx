'use client';

import { ChevronDown } from 'lucide-react';
import { useSyncExternalStore, type ReactNode } from 'react';

const narrowScreen = '(max-width: 1024px)';

function subscribe(onChange: () => void) {
  const media = window.matchMedia(narrowScreen);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export default function CourseSections({ children }: { children: ReactNode }) {
  const narrow = useSyncExternalStore(subscribe, () => window.matchMedia(narrowScreen).matches, () => false);
  if (!narrow) return <section className="study-section"><h2>Course sections</h2>{children}</section>;

  return (
    <details className="study-rep-disclosure">
      <summary>Course sections <ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="study-rep-sections-content">{children}</div>
    </details>
  );
}
