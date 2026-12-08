'use client';

import { useEffect, useState } from 'react';

export default function AndroidDownload({ url }: { url?: string }) {
  const [android, setAndroid] = useState(false);

  useEffect(() => {
    setAndroid(/\bAndroid\b/i.test(navigator.userAgent));
  }, []);

  if (!android || !url) return null;

  return (
    <p style={{ marginBlockStart: '1rem' }}>
      <a className="btn-secondary" href={url}>Download Talora for Android</a>
    </p>
  );
}
