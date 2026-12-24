'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/context/AuthContext';

export function DemoBanner({ className = '' }: { className?: string }) {
  const { session, logout } = useAuth();
  if (!session?.user.is_demo) return null;
  return (
    <p className={`px-4 py-2.5 rounded-lg bg-[#fbf2ed] border border-[#d9c1c0] text-sm text-[#544342] ${className}`}>
      You&apos;re in a demo. The clothes, people and posts are samples, and it&apos;s wiped after a day.{' '}
      <Link href="/login" onClick={logout} className="font-semibold text-[#380208] underline underline-offset-2">
        Create your own account
      </Link>
    </p>
  );
}
