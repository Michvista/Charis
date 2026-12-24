'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { startDemo } from '@/api/auth.api';
import { useAuth } from '@/lib/context/AuthContext';

type Props = { className: string; note?: string; noteClassName?: string };

/** Opens a ready-filled account and goes straight to the fitting room. */
export function DemoButton({ className, note, noteClassName = 'text-[#544342]' }: Props) {
  const { setSession } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'opening' | 'failed'>('idle');

  async function open() {
    setState('opening');
    try {
      setSession(await startDemo());
      router.push('/fitting-room');
    } catch {
      setState('failed');
    }
  }

  const message = {
    idle: note,
    opening: 'The server naps when it is quiet, so this can take up to a minute.',
    failed: 'The demo could not open. Please try again in a moment.',
  }[state];

  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={open} disabled={state === 'opening'} className={`disabled:opacity-60 ${className}`}>
        {state === 'opening' ? 'Opening the wardrobe...' : 'Try the demo'}
      </button>
      {message && <p role="status" className={`text-xs ${noteClassName}`}>{message}</p>}
    </div>
  );
}
