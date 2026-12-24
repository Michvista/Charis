'use client';

import { useEffect } from 'react';

const EVERY_MS = 5 * 60 * 1000;

/** Wakes the servers when someone arrives, and keeps them up while the page is being looked at. */
export function KeepAwake() {
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === 'visible') fetch('/api/wake').catch(() => {});
    };
    wake();
    const timer = setInterval(wake, EVERY_MS);
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
    };
  }, []);
  return null;
}
