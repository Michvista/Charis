'use client';

import { useState } from 'react';
import { checkPurchase, hostShopImage, type PurchaseCheck, type PurchaseQuery, type ShopItem } from '@/api/tryon.api';
import { GarmentImage } from '@/components/ui/GarmentImage';
import { ITEM_CATEGORIES } from '@/lib/constants';
import { DEMO_SHOP_ITEM } from '@/lib/demo';
import { shrinkPhoto } from '@/lib/fitting-room';

type Props = {
  token: string;
  isDemo?: boolean;
  onReady: (item: ShopItem, check: PurchaseCheck, query: PurchaseQuery) => void;
};

const FORMALITY = ['Very casual', 'Casual', 'Smart casual', 'Formal', 'Black tie'];
const FIELD = 'w-full px-3 py-2.5 border border-[#d9c1c0] rounded-lg text-sm bg-white outline-none focus:border-[#380208]';

export function ShopItemForm({ token, isDemo, onReady }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('top');
  const [formality, setFormality] = useState(3);
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const image = await hostShopImage(token, file ? await shrinkPhoto(file) : link.trim());
      const query = {
        name: name.trim(),
        category,
        color: image.color,
        formality_level: formality,
        ...(price ? { price: Number(price) } : {}),
      };
      onReady({ name: query.name, category, image_url: image.image_url }, await checkPurchase(token, query), query);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function tryExample() {
    setBusy(true);
    setError('');
    const { image_url, ...query } = DEMO_SHOP_ITEM;
    try {
      onReady({ name: query.name, category: query.category, image_url }, await checkPurchase(token, query), query);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 text-sm">
      {isDemo && (
        <button
          type="button"
          onClick={tryExample}
          disabled={busy}
          className="flex items-center gap-4 p-3 rounded-xl bg-[#fbf2ed] text-left hover:bg-[#f5ece7] disabled:opacity-50 transition-colors"
        >
          <GarmentImage src={DEMO_SHOP_ITEM.image_url} alt="" width={48} className="w-12 h-16 rounded-lg object-cover shrink-0" />
          <span>
            <span className="block font-semibold text-[#380208]">Check an example</span>
            <span className="text-[#544342]">Dark wash jeans, $89. Worth it?</span>
          </span>
        </button>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="font-semibold">Product photo</span>
        <label className="flex items-center gap-3 px-3 py-2.5 border border-dashed border-[#d9c1c0] rounded-lg cursor-pointer hover:border-[#380208] focus-within:border-[#380208]">
          <span className="font-semibold text-[#380208] shrink-0">Choose file</span>
          <span className="text-[#544342] truncate">{file?.name ?? 'A photo or screenshot of the item'}</span>
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {!file && (
          <input
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="or paste an image link (https://...)"
            aria-label="Product image link"
            className={FIELD}
          />
        )}
      </div>

      <label className="flex flex-col gap-1.5 font-semibold">
        What is it?
        <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Cropped linen blazer" className={`${FIELD} font-normal`} />
      </label>

      <div className="grid grid-cols-3 gap-3">
        <label className="flex flex-col gap-1.5 font-semibold">
          Type
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${FIELD} font-normal capitalize`}>
            {ITEM_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 font-semibold">
          Dressiness
          <select value={formality} onChange={(e) => setFormality(Number(e.target.value))} className={`${FIELD} font-normal`}>
            {FORMALITY.map((label, i) => <option key={label} value={i + 1}>{label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 font-semibold">
          Price
          <input type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Optional" className={`${FIELD} font-normal`} />
        </label>
      </div>

      {error && <p role="alert" className="text-red-700">{error}</p>}

      <button
        type="submit"
        disabled={busy || (!file && !link.trim())}
        className="py-3 bg-[#380208] text-white rounded-xl font-semibold hover:bg-[#54161b] disabled:opacity-40 transition-colors"
      >
        {busy ? 'Checking your wardrobe...' : 'Check it against my wardrobe'}
      </button>
    </form>
  );
}
