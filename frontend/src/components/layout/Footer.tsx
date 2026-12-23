import Link from 'next/link';

export function Footer() {
  return (
    <footer className="flex justify-between items-center pt-6 border-t border-[#d9c1c0]/50 text-xs text-[#867272]">
      <span>© 2026 Charis</span>
      <Link href="/privacy" className="hover:text-[#380208]">Privacy</Link>
    </footer>
  );
}
