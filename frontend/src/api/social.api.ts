import { requestAll, requestBackend } from './client';
import type { Friendship, OutfitShare } from '../lib/types';

export async function listSocialFeed(token: string): Promise<OutfitShare[]> {
  return requestAll('/social/feed/', token);
}

export async function createOutfitShare(token: string, data: { outfit_id: string; caption: string; visibility?: 'public' | 'friends' | 'link_only' }): Promise<OutfitShare> {
  return requestBackend<OutfitShare>('/social/shares/', {
    method: 'POST',
    token,
    body: data,
  });
}

export async function getOutfitShare(token: string, id: string): Promise<OutfitShare> {
  return requestBackend<OutfitShare>(`/social/shares/${id}/`, {
    method: 'GET',
    token,
  });
}

export async function updateOutfitShare(token: string, id: string, data: { caption?: string; visibility?: 'public' | 'friends' | 'link_only' }): Promise<OutfitShare> {
  return requestBackend<OutfitShare>(`/social/shares/${id}/`, {
    method: 'PATCH',
    token,
    body: data,
  });
}

export async function deleteOutfitShare(token: string, id: string): Promise<void> {
  await requestBackend(`/social/shares/${id}/`, {
    method: 'DELETE',
    token,
  });
}

export async function voteOutfitShare(token: string, shareId: string, value: 1 | -1): Promise<{ vote_count: number; vote_breakdown: { upvotes: number; downvotes: number } }> {
  return requestBackend(`/social/shares/${shareId}/vote/`, {
    method: 'POST',
    token,
    body: { value },
  });
}
export const voteShare = voteOutfitShare;

export async function removeVote(token: string, shareId: string): Promise<void> {
  await requestBackend(`/social/shares/${shareId}/vote/`, { method: 'DELETE', token });
}

export async function commentOutfitShare(token: string, shareId: string, text: string): Promise<NonNullable<OutfitShare['comments']>[number]> {
  return requestBackend(`/social/shares/${shareId}/comments/`, {
    method: 'POST',
    token,
    body: { text },
  });
}
export const addComment = commentOutfitShare;

export async function createFriendship(token: string, friendUserId: string): Promise<Friendship> {
  return requestBackend<Friendship>('/social/friendships/', {
    method: 'POST',
    token,
    body: { friend_user_id: friendUserId },
  });
}

export async function listFriendships(token: string): Promise<Friendship[]> {
  try {
    const res = await requestBackend<any>('/social/friendships/', {
      method: 'GET',
      token,
    });
    return Array.isArray(res) ? res : (res?.results ?? []);
  } catch (err) {
    console.warn('Friendships API unavailable, returning empty list', err);
    return [];
  }
}

export async function respondToFriendship(token: string, id: string, answer: 'accept' | 'reject'): Promise<Friendship> {
  return requestBackend<Friendship>(`/social/friendships/${id}/${answer}/`, { method: 'POST', token });
}
