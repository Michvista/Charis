'use client';

import { useState } from 'react';

type Props = { before?: string; after: string; alt: string; label: string };

/** Drag between your photo and the rendered look. The AI label is always on screen. */
export function BeforeAfter({ before, after, alt, label }: Props) {
  const [split, setSplit] = useState(50);

  return (
    <figure className="flex flex-col gap-2">
      <div className="relative rounded-2xl overflow-hidden bg-[#f5ece7] aspect-[3/4] select-none has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-[#380208] has-[input:focus-visible]:ring-offset-2">
        <img src={after} alt={alt} className="absolute inset-0 w-full h-full object-contain" draggable={false} />
        {before && (
          <>
            <img
              src={before}
              alt="Your original photo"
              className="absolute inset-0 w-full h-full object-contain bg-[#f5ece7]"
              style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
              draggable={false}
            />
            <div className="absolute inset-y-0 w-0.5 bg-white shadow pointer-events-none" style={{ left: `${split}%` }}>
              <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white text-[#380208] grid place-items-center text-sm font-bold shadow-lg">
                ↔
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={split}
              onChange={(e) => setSplit(Number(e.target.value))}
              aria-label="Compare your photo with the look"
              className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
            />
            <span className="absolute top-3 left-3 bg-black/60 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full pointer-events-none">You</span>
          </>
        )}
        <span className="absolute bottom-3 right-3 bg-black/70 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full pointer-events-none">
          {label}
        </span>
      </div>
      <figcaption className="text-xs text-[#544342]">
        {label}. It shows how the pieces go together, not exact fit or size.
      </figcaption>
    </figure>
  );
}
