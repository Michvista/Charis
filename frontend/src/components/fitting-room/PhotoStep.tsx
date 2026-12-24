'use client';

import { useState } from 'react';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import { Camera01Icon } from '@hugeicons/core-free-icons';

type Props = { onPhoto: (file: File) => Promise<void> };

export function PhotoStep({ onPhoto }: Props) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    await onPhoto(file);
    setBusy(false);
  }

  return (
    <div className="rounded-2xl border border-dashed border-[#d9c1c0] bg-white p-6 md:p-8 flex flex-col gap-6 min-h-[420px] justify-center">
      <div>
        <h2 className="serif text-2xl font-bold">Start with a photo of you</h2>
        <p className="text-sm text-[#544342] mt-2 leading-relaxed">
          Full length works best: standing, facing the camera, good light, nobody else in the shot.
        </p>
      </div>

      <label className="flex gap-3 items-start text-sm text-[#544342] leading-relaxed cursor-pointer">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-1 w-4 h-4 accent-[#380208] shrink-0"
        />
        <span>
          This is a photo of me and I&apos;m 18 or over. I agree to it being sent to Clothsy, a virtual try-on
          service, to create these pictures. Clothsy keeps the photo and the results for 90 days and uses them to
          train its AI. Charis doesn&apos;t keep your photo.{' '}
          <Link href="/privacy" className="underline underline-offset-2 text-[#380208]">How photos are handled</Link>
        </span>
      </label>

      <label
        className={`relative flex items-center justify-center gap-2 py-3.5 rounded-xl text-sm font-semibold text-white transition-colors focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-[#380208] ${
          agreed && !busy ? 'bg-[#380208] hover:bg-[#54161b] cursor-pointer' : 'bg-[#380208]/40 cursor-not-allowed'
        }`}
      >
        <HugeiconsIcon icon={Camera01Icon} size={18} />
        {busy ? 'Adding your photo...' : 'Choose a photo'}
        <input type="file" accept="image/*" disabled={!agreed || busy} onChange={choose} className="sr-only" />
      </label>
    </div>
  );
}
