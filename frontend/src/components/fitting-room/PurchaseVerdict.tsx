import { GarmentImage } from '@/components/ui/GarmentImage';
import type { PurchaseCheck, ShopItem } from '@/api/tryon.api';

const HEADLINE = {
  buy: { text: 'Worth buying', style: 'text-emerald-800' },
  think: { text: 'Think about it', style: 'text-amber-800' },
  skip: { text: 'Leave it', style: 'text-red-800' },
};
const MARK = { good: ['+', 'text-emerald-700'], neutral: ['·', 'text-[#867272]'], bad: ['−', 'text-red-700'] } as const;

export function PurchaseVerdict({ item, check, onRemove }: { item: ShopItem; check: PurchaseCheck; onRemove: () => void }) {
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

      <p className="text-xs text-[#867272]">
        Based on {check.wardrobe_size} piece{check.wardrobe_size === 1 ? '' : 's'} in your library.
      </p>
    </div>
  );
}
