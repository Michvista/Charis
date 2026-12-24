'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/context/AuthContext';
import { Sidebar } from './Sidebar';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { session, logout } = useAuth();
  return (
    <div className="flex min-h-screen bg-[#fff8f5]">
      <Sidebar />
      <main className="flex-1 ml-0 md:ml-[64px] min-w-0 p-4 pb-24 md:p-12 md:pb-12">
        {session?.user.is_demo && (
          <p className="mb-6 px-4 py-2.5 rounded-lg bg-[#fbf2ed] border border-[#d9c1c0] text-sm text-[#544342]">
            You&apos;re in a demo with sample clothes. It&apos;s wiped after a day.{' '}
            <Link href="/login" onClick={logout} className="font-semibold text-[#380208] underline underline-offset-2">
              Create your own account
            </Link>
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
