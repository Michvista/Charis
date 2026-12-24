import Link from 'next/link';
import { GarmentImage } from '@/components/ui/GarmentImage';
import type { PurchaseCheck, PurchaseQuery, ShopItem } from '@/api/tryon.api';

const HEADLINE = {
  buy: { text: 'Worth buying', style: 'text-emerald-800' },
  think: { text: 'Think about it', style: 'text-amber-800' },
  skip: { text: 'Leave it', style: 'text-red-800' },
};
const MARK = { good: ['+', 'text-emerald-700'], neutral: ['·', 'text-[#867272]'], bad: ['−', 'text-red-700'] } as const;

type Props = {
  item: ShopItem;
  check: PurchaseCheck;
  query: PurchaseQuery;
  skipped: boolean;
  onRemove: () => void;
  onRecolor: (color: string) => void;
  onSkip: () => void;
};

export function PurchaseVerdict({ item, check, query, skipped, onRemove, onRecolor, onSkip }: Props) {
  const headline = HEADLINE[check.verdict];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-4 items-center">
        <GarmentImage src={item.image_url} alt={item.name} width={64} className="w-16 h-20 rounded-lg object-cover shrink-0" />
        <div className="min-w-0">
          <p className="text-sm text-[#544342] truncate">{item.name}</p>
          <p className={`serif text-2xl font-bold ${headline.style}`}>{headline.text}</p>
        </div>
        <button onClick={onRemove} className="ml-auto text-xs font-semibold text-[#544342] underline underline-offset-2 hover:text-[#380208]">
          Remove
        </button>
      </div>

      <ul className="flex flex-col gap-2 text-sm text-[#1e1b18]">
        {check.reasons.map((reason) => (
          <li key={reason.text} className="flex gap-2.5">
            <span aria-hidden className={`font-bold w-3 text-center shrink-0 ${MARK[reason.tone][1]}`}>{MARK[reason.tone][0]}</span>
            {reason.text}
          </li>
        ))}
      </ul>

      {check.similar_items.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-[#544342]">You already own</span>
          <div className="flex gap-2">
            {check.similar_items.map((piece) => (
              <GarmentImage key={piece.id} src={piece.image_url} alt={piece.name} width={56} className="w-14 h-[72px] rounded-lg object-cover" />
            ))}
          </div>
        </div>
      )}

      <label className="flex items-center gap-2.5 text-sm text-[#544342]">
        <input
          type="color"
          key={query.color}
          defaultValue={query.color}
          onBlur={(e) => e.target.value !== query.color && onRecolor(e.target.value)}
          className="w-8 h-8 rounded-md border border-[#d9c1c0] cursor-pointer"
        />
        The colour we read from the photo. Tap to fix it.
      </label>

      {skipped ? (
        <p role="status" className="py-3 px-4 rounded-xl bg-emerald-50 text-sm font-semibold text-emerald-900">
          {query.price ? `$${query.price.toLocaleString('en-US')} still in your pocket. ` : 'Left on the shelf. '}
          <Link href="/analytics" className="underline underline-offset-2">See your total</Link>
        </p>
      ) : (
        <button onClick={onSkip} className="py-3 border border-[#d9c1c0] rounded-xl text-sm font-semibold hover:border-[#380208] transition-colors">
          I&apos;m not buying it
        </button>
      )}

      <p className="text-xs text-[#867272]">
        Based on {check.wardrobe_size} piece{check.wardrobe_size === 1 ? '' : 's'} in your library.
      </p>
    </div>
  );
}
