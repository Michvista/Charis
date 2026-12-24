import { ApiError, requestAll, requestBackend, requestStyling } from './client';
import type { Occasion, StylingCombo, StyleAdvisorSuggestion, VerdictResponse } from '../lib/types';

export async function listOccasions(token: string): Promise<Occasion[]> {
  try {
    const raw = await requestStyling<any[]>('/occasions', {
      method: 'GET',
      token,
    });
    if (!Array.isArray(raw)) return [];
    return raw.map((item: any) => ({
      id: String(item.id || item._id || item.props?.id || ''),
      name: String(item.name || item.props?.name || 'Unnamed Occasion'),
      formalityLevel: Number(item.formalityLevel ?? item.props?.formalityLevel ?? 1),
    }));
  } catch (err) {
    console.warn('Styling occasions API fetch error:', err);
    return [];
  }
}

export async function createOccasion(token: string, data: { name: string; formalityLevel: number }): Promise<Occasion> {
  const raw = await requestStyling<any>('/occasions', {
    method: 'POST',
    token,
    body: data,
  });
  return {
    id: String(raw.id || raw._id || raw.props?.id || ''),
    name: String(raw.name || raw.props?.name || data.name),
    formalityLevel: Number(raw.formalityLevel ?? raw.props?.formalityLevel ?? data.formalityLevel),
  };
}

export async function generateCombos(token: string, data: { occasionId?: string; targetSeason?: string; items: StylingCombo['items'] }): Promise<{ outfitId: string; status: string }> {
  return requestStyling<{ outfitId: string; status: string }>('/combos', {
    method: 'POST',
    token,
    body: data,
  });
}

export async function requestVerdict(token: string, data: { occasionId?: string; items: Array<{ wardrobeItemId: string; itemRole: string; imageUrl?: string; colorHex?: string; formalityLevel?: number; seasonTags?: string[] }> }): Promise<{ outfitId: string; status: string }> {
  return requestStyling<{ outfitId: string; status: string }>('/verdict', {
    method: 'POST',
    token,
    body: data,
  });
}

export async function fetchVerdict(token: string, outfitId: string): Promise<VerdictResponse> {
  return requestStyling<VerdictResponse>(`/verdict/${outfitId}`, {
    method: 'GET',
    token,
  });
}

/** Wait for a verdict or a set of combos. Returns null if it takes over three minutes. */
export async function waitForOutfit(token: string, outfitId: string): Promise<VerdictResponse | null> {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    try {
      const outfit = await fetchVerdict(token, outfitId);
      if (outfit.status === 'done' || outfit.status === 'failed') return outfit;
    } catch (err) {
      // A dropped poll is fine, but being signed out or refused won't fix itself.
      if (err instanceof ApiError && [401, 403, 404].includes(err.status)) throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return null;
}

export async function completeStyleAdvisor(token: string, data: { occasion_description: string; occasion_formality?: number; current_item_descriptions?: string[]; occasion_id?: string }): Promise<{ suggestions: StyleAdvisorSuggestion[]; summary?: string; source_files?: string[]; retrieval?: string }> {
  return requestBackend<{ suggestions: StyleAdvisorSuggestion[]; summary?: string; source_files?: string[]; retrieval?: string }>('/styleadvisor/complete/', {
    method: 'POST',
    token,
    body: data,
  });
}

/** The last advice given, so it survives a new browser or device. */
export async function latestSuggestions(token: string): Promise<StyleAdvisorSuggestion[]> {
  return requestBackend<StyleAdvisorSuggestion[]>('/styleadvisor/suggestions/latest/', { token });
}

export type WishlistItem = {
  id: string;
  user: string;
  suggestion_id?: string | null;
  occasion_description: string;
  item_description: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  created_at: string;
  updated_at: string;
};

export async function listWishlist(token: string): Promise<WishlistItem[]> {
  return requestAll('/styleadvisor/wishlist/', token);
}

export async function createWishlistItem(token: string, data: { suggestion_id?: string; occasion_description?: string; item_description: string; reason?: string; priority: string }): Promise<WishlistItem> {
  return requestBackend<WishlistItem>('/styleadvisor/wishlist/', { method: 'POST', token, body: data });
}

export async function deleteWishlistItem(token: string, id: string): Promise<void> {
  await requestBackend(`/styleadvisor/wishlist/${id}/`, { method: 'DELETE', token });
}
