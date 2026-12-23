import { requestAll, requestBackend } from './client';

export type OutfitItemSnapshot = {
  name: string;
  image_url?: string;
  category: string;
  wardrobe_item_id?: string;
  color_hex?: string;
  formality_level?: number;
};

export type OutfitRecord = {
  id: string;
  user: string;
  outfit_id: string;
  name: string;
  score: number;
  verdict: string;
  visual_notes: string;
  items: OutfitItemSnapshot[];
  item_count: number;
  is_public?: boolean;
  created_at: string;
  updated_at: string;
};

export type CreateOutfitInput = {
  outfit_id: string;
  name?: string;
  score?: number;
  verdict?: string;
  visual_notes?: string;
  items?: OutfitItemSnapshot[];
};

export async function listOutfits(token: string): Promise<OutfitRecord[]> {
  return requestAll('/outfits/', token);
}

export async function createOutfit(token: string, data: CreateOutfitInput): Promise<OutfitRecord> {
  return requestBackend<OutfitRecord>('/outfits/', { method: 'POST', token, body: data });
}

export async function getOutfit(token: string, id: string): Promise<OutfitRecord> {
  return requestBackend<OutfitRecord>(`/outfits/${id}/`, { method: 'GET', token });
}

export async function deleteOutfit(token: string, id: string): Promise<void> {
  await requestBackend(`/outfits/${id}/`, { method: 'DELETE', token });
}

/** Make a saved look readable by anyone with the link, then return that link. */
export async function shareOutfit(token: string, outfit: OutfitRecord): Promise<string> {
  if (!outfit.is_public) {
    await requestBackend(`/outfits/${outfit.id}/share/`, { method: 'POST', token });
  }
  return `${window.location.origin}/outfits/${outfit.outfit_id}`;
}

export type PublicOutfit = Pick<
  OutfitRecord,
  'outfit_id' | 'name' | 'score' | 'verdict' | 'visual_notes' | 'items' | 'item_count' | 'created_at'
>;

export async function getPublicOutfit(outfitId: string): Promise<PublicOutfit> {
  return requestBackend<PublicOutfit>(`/lookbook/${outfitId}/`);
}
