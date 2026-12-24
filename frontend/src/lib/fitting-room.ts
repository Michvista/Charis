import type { WardrobeItem } from './types';

export const MAX_PIECES = 4;

/** Open the fitting room with these wardrobe pieces already picked. */
export function fittingRoomLink(itemIds: string[]): string {
  return itemIds.length ? `/fitting-room?items=${itemIds.join(',')}` : '/fitting-room';
}

type Piece = { id: string; category: string };

function conflicts(a: string, b: string): boolean {
  return a === b || (a === 'dress' && (b === 'top' || b === 'bottom')) || (b === 'dress' && (a === 'top' || a === 'bottom'));
}

/**
 * Add a piece the way you would put it on: it replaces whatever it can't be
 * worn with. Returns null when the look is already full.
 */
export function addPiece<T extends Piece>(picked: T[], piece: T, max = MAX_PIECES): T[] | null {
  const next = [...picked.filter((p) => !conflicts(p.category, piece.category)), piece];
  return next.length > max ? null : next;
}

const PRIORITY = ['dress', 'top', 'bottom', 'shoes', 'outerwear', 'bag', 'accessory'];

/** Fit as many of these into one look as possible, main garments first. */
export function fitTogether<T extends Piece>(pieces: T[]): T[] {
  return [...pieces]
    .sort((a, b) => PRIORITY.indexOf(a.category) - PRIORITY.indexOf(b.category))
    .reduce<T[]>((look, piece) => {
      const fits = look.length < MAX_PIECES && !look.some((p) => conflicts(p.category, piece.category));
      return fits ? [...look, piece] : look;
    }, []);
}

/** A full outfit from the pieces that get the least wear. */
export function leastWornOutfit(items: WardrobeItem[]): WardrobeItem[] {
  const least = (category: string) =>
    items
      .filter((i) => i.category === category && i.image_url)
      .sort((a, b) => a.times_worn - b.times_worn)[0];
  const [dress, top, bottom, shoes] = ['dress', 'top', 'bottom', 'shoes'].map(least);

  const separates = top && bottom ? [bottom, top] : null;
  const wears = (pieces: WardrobeItem[]) => pieces.reduce((sum, p) => sum + p.times_worn, 0) / pieces.length;
  const base = dress && (!separates || wears([dress]) < wears(separates)) ? [dress] : separates;
  return base ? [...base, shoes].filter((piece) => piece !== undefined) : [];
}

/** Somewhere sensible to start: the most worn top, bottom and shoes, or a dress. */
export function favouriteOutfit(items: WardrobeItem[]): WardrobeItem[] {
  const favourite = (category: string) =>
    items.filter((i) => i.category === category).sort((a, b) => b.times_worn - a.times_worn)[0];
  const [dress, top, bottom, shoes] = ['dress', 'top', 'bottom', 'shoes'].map(favourite);
  const base = top && bottom ? [top, bottom] : dress ? [dress] : [top ?? bottom];
  return [...base, shoes].filter((piece) => piece !== undefined);
}

/** Shrink a photo in the browser so it uploads quickly and loses its metadata. */
export async function shrinkPhoto(file: Blob, maxSide = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error("This photo can't be opened here. Try a JPEG or PNG.");
  });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not read this photo.');
  // JPEG has no transparency, so cut-out product shots get a white background.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Your browser could not read this photo.'))), 'image/jpeg', 0.9),
  );
}

export type MyPhoto = { id: string; expiresAt: string; preview: string };

const PHOTO_KEY = 'charis.fitting_room.photo';

// The preview stays in this browser tab and is gone when the tab closes.
export function rememberPhoto(photo: MyPhoto | null): void {
  try {
    if (photo) sessionStorage.setItem(PHOTO_KEY, JSON.stringify(photo));
    else sessionStorage.removeItem(PHOTO_KEY);
  } catch {
    // Storage is full or blocked: the photo still works until the page reloads.
  }
}

export function recallPhoto(): MyPhoto | null {
  try {
    const photo: MyPhoto | null = JSON.parse(sessionStorage.getItem(PHOTO_KEY) ?? 'null');
    const minutesLeft = photo ? (Date.parse(photo.expiresAt) - Date.now()) / 60_000 : 0;
    return minutesLeft > 20 ? photo : null;
  } catch {
    return null;
  }
}

export function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Your browser could not read this photo.'));
    reader.readAsDataURL(blob);
  });
}
