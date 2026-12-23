'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ApiError } from '@/api/client';
import { getPublicOutfit, type PublicOutfit } from '@/api/outfits.api';
import { verdictBadgeClass, verdictBadgeLabel } from '@/components/outfits/OutfitSnapshotCard';
import { GarmentImage } from '@/components/ui/GarmentImage';

/** A look its owner has shared. Anyone with the link can open it, signed in or not. */
export default function SharedOutfitPage() {
  const { id } = useParams<{ id: string }>();
  const [outfit, setOutfit] = useState<PublicOutfit | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    getPublicOutfit(id)
      .then(setOutfit)
      .catch((err) =>
        setProblem(
          err instanceof ApiError && err.status === 404
            ? 'This look is private or no longer exists.'
            : 'This look could not be loaded. Please try again.',
        ),
      );
  }, [id]);

  return (
    <main className="max-w-4xl mx-auto px-6 py-12 flex flex-col gap-8 min-h-screen">
      <Link href="/" className="serif text-2xl font-bold text-[#380208]">Charis</Link>
      {problem ? (
        <p role="alert" className="text-[#544342]">{problem}</p>
      ) : !outfit ? (
        <p className="text-[#867272]">Loading this look...</p>
      ) : (
        <>
          <header className="flex flex-col gap-3">
            <h1 className="serif text-4xl font-bold">{outfit.name || 'A shared look'}</h1>
            <div className="flex items-center gap-3 text-sm">
              <span className={`text-[11px] font-bold px-3 py-1 rounded-full border ${verdictBadgeClass(outfit.verdict)}`}>
                {verdictBadgeLabel(outfit.verdict)}
              </span>
              <span className="text-[#544342]">{outfit.score}% harmony</span>
            </div>
            {outfit.visual_notes && <p className="text-[#544342] leading-relaxed max-w-2xl">{outfit.visual_notes}</p>}
          </header>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {outfit.items.map((item, index) => (
              <figure key={index} className="flex flex-col gap-2">
                <GarmentImage src={item.image_url} alt={item.name} width={220} className="w-full aspect-[3/4] object-cover rounded-xl" />
                <figcaption>
                  <p className="text-sm font-semibold truncate">{item.name}</p>
                  <p className="text-xs text-[#867272] capitalize">{item.category}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
