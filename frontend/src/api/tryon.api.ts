import { requestBackend } from './client';

export type LookLayer = {
  position: number;
  wardrobe_item: string | null;
  title: string;
  category: string;
  status: 'waiting' | 'pending' | 'success' | 'skipped';
  note: string;
  from_cache: boolean;
  result_url: string;
  seconds: number | null;
};

export type Look = {
  id: string;
  status: 'running' | 'success' | 'partial' | 'failed';
  error_code: string;
  error_message: string;
  layers: LookLayer[];
  image_url: string;
  is_saved: boolean;
  ai_label: string;
  created_at: string;
  finished_at: string | null;
};

export type ShopItem = { name: string; category: string; image_url: string };

export type PurchaseQuery = { name: string; category: string; color: string; formality_level: number; price?: number };

export type SkippedPurchase = { id: string; name: string; image_url: string; price: string | null; created_at: string };

export type SkippedSummary = { count: number; total: string; items: SkippedPurchase[] };

export type PurchaseCheck = {
  verdict: 'buy' | 'think' | 'skip';
  reasons: Array<{ tone: 'good' | 'neutral' | 'bad'; text: string }>;
  outfits_unlocked: number;
  similar_items: Array<{ id: string; name: string; image_url: string }>;
  yearly_wears: number | null;
  cost_per_wear: number | null;
  wardrobe_size: number;
};

export function uploadPersonPhoto(token: string, image: Blob): Promise<{ id: string; expires_at: string }> {
  const body = new FormData();
  body.append('image', image, 'me.jpg');
  body.append('consent', 'true');
  return requestBackend('/tryon/photos/', { method: 'POST', token, body });
}

export function hostShopImage(token: string, source: Blob | string): Promise<{ image_url: string; color: string }> {
  const body = new FormData();
  if (typeof source === 'string') body.append('image_url', source);
  else body.append('image', source, 'item.jpg');
  return requestBackend('/tryon/shop-image/', { method: 'POST', token, body });
}

export function checkPurchase(
  token: string,
  item: PurchaseQuery,
): Promise<PurchaseCheck> {
  return requestBackend('/tryon/purchase-check/', { method: 'POST', token, body: item });
}

export function skipPurchase(
  token: string,
  item: { name: string; image_url: string; price?: number },
): Promise<SkippedPurchase> {
  return requestBackend('/tryon/skipped/', { method: 'POST', token, body: item });
}

export function listSkippedPurchases(token: string): Promise<SkippedSummary> {
  return requestBackend('/tryon/skipped/', { token });
}

export function createLook(
  token: string,
  look: { photo_id: string; item_ids: string[]; shop_item?: ShopItem },
): Promise<Look> {
  return requestBackend('/tryon/looks/', { method: 'POST', token, body: look });
}

/** Each read also moves a running look forward. */
export function getLook(token: string, id: string): Promise<Look> {
  return requestBackend(`/tryon/looks/${id}/`, { token });
}

export function listSavedLooks(token: string): Promise<Look[]> {
  return requestBackend('/tryon/looks/', { token });
}

export function saveLook(token: string, id: string): Promise<Look> {
  return requestBackend(`/tryon/looks/${id}/save/`, { method: 'POST', token });
}

export async function deleteLook(token: string, id: string): Promise<void> {
  await requestBackend(`/tryon/looks/${id}/`, { method: 'DELETE', token });
}
