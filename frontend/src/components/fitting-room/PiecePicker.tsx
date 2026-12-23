'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { GarmentImage } from '@/components/ui/GarmentImage';
import { ITEM_CATEGORIES } from '@/lib/constants';
import type { WardrobeItem } from '@/lib/types';

type Props = {
  items: WardrobeItem[];
  loading: boolean;
  pickedIds: Set<string>;
  onToggle: (item: WardrobeItem) => void;
};

export function PiecePicker({ items, loading, pickedIds, onToggle }: Props) {
  const [category, setCategory] = useState('all');
  const categories = useMemo(() => ITEM_CATEGORIES.filter((c) => items.some((i) => i.category === c)), [items]);
  const shown = category === 'all' ? items : items.filter((i) => i.category === category);

  if (loading) return <p className="text-sm text-[#867272] py-8 text-center">Opening your wardrobe...</p>;

  if (items.length === 0) {
    return (
      <p className="text-sm text-[#544342] py-6 leading-relaxed">
        Your library is empty. <Link href="/wardrobe" className="underline underline-offset-2 text-[#380208] font-semibold">Add a few pieces</Link>, or
        try on something from a shop.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {['all', ...categories].map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            aria-pressed={category === c}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold capitalize shrink-0 transition-colors ${
              category === c ? 'bg-[#1e1b18] text-white' : 'bg-[#fbf2ed] text-[#544342] hover:bg-[#efe6e2]'
            }`}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-2 max-h-[340px] overflow-y-auto p-0.5">
        {shown.map((item) => {
          const picked = pickedIds.has(item.id);
          return (
            <button
              key={item.id}
              onClick={() => onToggle(item)}
              disabled={!item.image_url}
              aria-pressed={picked}
              title={item.image_url ? item.name : `${item.name} needs a photo first`}
              className={`relative aspect-[3/4] bg-[#f5ece7] rounded-lg overflow-hidden outline-offset-1 transition disabled:opacity-40 disabled:cursor-not-allowed ${
                picked ? 'outline-2 outline-[#380208]' : 'hover:opacity-85'
              }`}
            >
              <GarmentImage src={item.image_url} alt={item.name} width={110} className="w-full h-full object-cover" />
              {picked && (
                <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#380208] text-white text-[11px] grid place-items-center">✓</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
