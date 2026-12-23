'use client';

import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@/lib/context/AuthContext';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Home01Icon,
  Book01Icon,
  TShirtIcon,
  Luggage01Icon,
  UserGroupIcon,
  Analytics01Icon,
  SparklesIcon,
  Settings01Icon,
  Shirt01Icon,
  HangerIcon
} from '@hugeicons/core-free-icons';

const NAV_ITEMS = [
  { id: 'home', icon: Home01Icon, label: 'Home', path: '/' },
  { id: 'wardrobe', icon: Book01Icon, label: 'Library', path: '/wardrobe' },
  { id: 'styling', icon: TShirtIcon, label: 'Styling', path: '/styling' },
  { id: 'fitting-room', icon: HangerIcon, label: 'Fitting Room', path: '/fitting-room' },
  { id: 'outfits', icon: Shirt01Icon, label: 'Outfits', path: '/outfits' },
  { id: 'trips', icon: Luggage01Icon, label: 'Trips', path: '/trips' },
  { id: 'social', icon: UserGroupIcon, label: 'Lookbook', path: '/social' },
  { id: 'analytics', icon: Analytics01Icon, label: 'Analytics', path: '/analytics' },
  { id: 'advisor', icon: SparklesIcon, label: 'Advisor', path: '/advisor' },
  { id: 'settings', icon: Settings01Icon, label: 'Settings', path: '/settings' },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { session } = useAuth();

  return (
    <>
      {/* Desktop Sidebar (md+) */}
      <aside className="hidden md:flex fixed left-0 top-0 bottom-0 w-[64px] flex-col items-center py-5 bg-[#fff8f5]/90 border-r border-[#d9c1c0] backdrop-blur-xl z-50 gap-3">
        <div
          className="serif text-[28px] font-bold text-[#380208] cursor-pointer leading-none tracking-tight py-1"
          onClick={() => router.push('/')}
        >
          C.
        </div>

        <button onClick={() => router.push('/settings')} title="Account Settings">
          {session?.user?.avatar_url ? (
            <img src={session.user.avatar_url} alt="avatar" className="w-10 h-10 rounded-xl object-cover hover:ring-2 hover:ring-[#380208] transition-all" />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-[#380208]/10 text-[#380208] font-bold text-base grid place-items-center hover:bg-[#380208]/20 transition-all">
              {session?.user?.username?.[0]?.toUpperCase() ?? 'C'}
            </div>
          )}
        </button>

        <nav className="flex flex-col gap-1 flex-1 mt-2 w-full px-2">
          {NAV_ITEMS.map(({ id, icon, label, path }) => {
            const isActive = pathname === path || (path !== '/' && pathname.startsWith(path));
            return (
              <button
                key={id}
                className={`w-full h-11 rounded-xl grid place-items-center transition-all duration-200 ${
                  isActive
                    ? 'bg-[#380208]/10 text-[#380208] shadow-[inset_3px_0_0_#380208]'
                    : 'text-[#544342] hover:bg-[#380208]/5 hover:text-[#380208] hover:-translate-y-0.5'
                }`}
                onClick={() => router.push(path)}
                title={label}
                aria-label={label}
              >
                <HugeiconsIcon icon={icon} size={20} />
              </button>
            );
          })}
        </nav>

        <div className="px-2 w-full flex justify-center">
          <button
            className="w-11 h-11 rounded-2xl bg-[#380208] text-white text-2xl grid place-items-center font-light transition-all hover:-translate-y-0.5 shadow-lg shadow-[#380208]/30"
            onClick={() => router.push('/wardrobe')}
            title="Add Item"
          >
            +
          </button>
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar (< md) */}
      <nav className="flex md:hidden fixed bottom-0 left-0 right-0 h-16 bg-[#fff8f5]/95 border-t border-[#d9c1c0] z-50 items-center px-2 backdrop-blur-xl overflow-x-auto no-scrollbar">
        {NAV_ITEMS.map(({ id, icon, label, path }) => {
          const isActive = pathname === path || (path !== '/' && pathname.startsWith(path));
          return (
            <button
              key={id}
              className={`flex flex-col items-center justify-center shrink-0 min-w-[68px] p-1 text-[11px] font-medium transition-colors ${
                isActive ? 'text-[#380208] font-bold' : 'text-[#867272]'
              }`}
              onClick={() => router.push(path)}
            >
              <HugeiconsIcon icon={icon} size={18} />
              <span className="mt-0.5">{label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
