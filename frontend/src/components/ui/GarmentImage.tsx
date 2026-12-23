'use client';

import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { TShirtIcon } from '@hugeicons/core-free-icons';
import { sized } from '@/lib/images';

type Props = {
  src?: string | null;
  alt: string;
  /** Width in CSS pixels the picture is shown at. Twice that is requested for sharp screens. */
  width?: number;
  className?: string;
  draggable?: boolean;
};

/** A garment photo, or a plain placeholder when there is none to show. */
export function GarmentImage({ src, alt, width = 320, className = '', draggable }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <div role="img" aria-label={alt} className={`grid place-items-center bg-[#f5ece7] text-[#c2a9a7] ${className}`}>
        <HugeiconsIcon icon={TShirtIcon} size={Math.min(32, Math.max(14, width / 4))} />
      </div>
    );
  }

  return (
    <img
      src={sized(src, width * 2)}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={draggable}
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}
