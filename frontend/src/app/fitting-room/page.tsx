'use client';

import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { AuthGuard } from '@/components/layout/AuthGuard';
import { Footer } from '@/components/layout/Footer';
import { BeforeAfter } from '@/components/fitting-room/BeforeAfter';
import { LayerProgress } from '@/components/fitting-room/LayerProgress';
import { PhotoStep } from '@/components/fitting-room/PhotoStep';
import { PiecePicker } from '@/components/fitting-room/PiecePicker';
import { PurchaseVerdict } from '@/components/fitting-room/PurchaseVerdict';
import { ShopItemForm } from '@/components/fitting-room/ShopItemForm';
import { useLook } from '@/components/fitting-room/useLook';
import { listWardrobeItems, logWear } from '@/api/wardrobe.api';
import {
  checkPurchase,
  createLook,
  deleteLook,
  listSavedLooks,
  saveLook,
  skipPurchase,
  uploadPersonPhoto,
  type Look,
  type PurchaseCheck,
  type PurchaseQuery,
  type ShopItem,
} from '@/api/tryon.api';
import { useAuth } from '@/lib/context/AuthContext';
import { useToast } from '@/lib/context/ToastContext';
import {
  addPiece,
  fitTogether,
  leastWornOutfit,
  MAX_PIECES,
  recallPhoto,
  rememberPhoto,
  shrinkPhoto,
  toDataUrl,
  type MyPhoto,
} from '@/lib/fitting-room';
import { DEMO_LOOK } from '@/lib/demo';
import { sized } from '@/lib/images';
import type { WardrobeItem } from '@/lib/types';

const SHOP_ID = 'shop';
type Picked = { id: string; category: string; name: string };
type Shop = { item: ShopItem; check: PurchaseCheck; query: PurchaseQuery; skipped: boolean };

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Please try again.');

export default function FittingRoomPage() {
  const { session } = useAuth();
  const token = session?.accessToken;
  const { toastSuccess, toastError } = useToast();

  const [photo, setPhoto] = useState<MyPhoto | null>(null);
  const [wardrobe, setWardrobe] = useState<WardrobeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [shop, setShop] = useState<Shop | null>(null);
  const [tab, setTab] = useState<'own' | 'shop'>('own');
  const [saved, setSaved] = useState<Look[]>([]);
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wornLookId, setWornLookId] = useState<string | null>(null);
  const { look, setLook, running, seconds } = useLook(token);

  useEffect(() => setPhoto(recallPhoto()), []);

  useEffect(() => {
    if (!token) return;
    listSavedLooks(token).then(setSaved).catch(() => {});
    listWardrobeItems(token)
      .then((items) => {
        setWardrobe(items);
        const wanted = new URLSearchParams(window.location.search).get('items')?.split(',') ?? [];
        const pieces = items.filter((item) => wanted.includes(item.id) && item.image_url);
        const together = fitTogether(pieces);
        setPicked(together);
        if (together.length < pieces.length) {
          toastSuccess('Main Pieces Picked', `You can try on ${MAX_PIECES} pieces at once, one of each type.`);
        }
      })
      .catch((err) => toastError('Could Not Open Your Wardrobe', errorText(err)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const pickedIds = useMemo(() => new Set(picked.map((p) => p.id)), [picked]);
  const image = look?.image_url ?? '';
  const wornIds = look?.layers.flatMap((l) => (l.status === 'success' && l.wardrobe_item ? [l.wardrobe_item] : [])) ?? [];

  async function addPhoto(file: File) {
    if (!token) return;
    try {
      const blob = await shrinkPhoto(file);
      const { id, expires_at } = await uploadPersonPhoto(token, blob);
      const next = { id, expiresAt: expires_at, preview: await toDataUrl(await shrinkPhoto(blob, 1000)) };
      setPhoto(next);
      rememberPhoto(next);
    } catch (err) {
      toastError('Photo Not Added', errorText(err));
    }
  }

  function changePhoto() {
    setPhoto(null);
    rememberPhoto(null);
    setLook(null);
  }

  function pick(piece: Picked) {
    const next = addPiece(picked, piece);
    if (!next) {
      toastError('That Look Is Full', `You can try on up to ${MAX_PIECES} pieces at once. Take one off first.`);
      return false;
    }
    setPicked(next);
    return true;
  }

  function toggle(item: WardrobeItem) {
    if (pickedIds.has(item.id)) setPicked(picked.filter((p) => p.id !== item.id));
    else pick(item);
  }

  function removeShopItem() {
    setShop(null);
    setPicked(picked.filter((p) => p.id !== SHOP_ID));
  }

  async function recolorShopItem(color: string) {
    if (!token || !shop) return;
    const query = { ...shop.query, color };
    try {
      setShop({ ...shop, query, check: await checkPurchase(token, query) });
    } catch (err) {
      toastError('Not Updated', errorText(err));
    }
  }

  async function skipShopItem() {
    if (!token || !shop) return;
    setShop({ ...shop, skipped: true });
    try {
      await skipPurchase(token, { name: shop.item.name, image_url: shop.item.image_url, price: shop.query.price });
    } catch (err) {
      setShop({ ...shop, skipped: false });
      toastError('Not Saved', errorText(err));
    }
  }

  function wearTheUnworn() {
    const outfit = leastWornOutfit(wardrobe);
    if (outfit.length === 0) {
      toastError('Not Enough Pieces', 'Add a top and bottom, or a dress, with photos first.');
      return;
    }
    setPicked(outfit);
  }

  async function dressMe() {
    if (!token || !photo) return;
    setStarting(true);
    try {
      setLook(
        await createLook(token, {
          photo_id: photo.id,
          item_ids: picked.filter((p) => p.id !== SHOP_ID).map((p) => p.id),
          shop_item: shop && pickedIds.has(SHOP_ID) ? shop.item : undefined,
        }),
      );
    } catch (err) {
      toastError('Could Not Start', errorText(err));
    } finally {
      setStarting(false);
    }
  }

  async function keepLook() {
    if (!token || !look) return;
    setSaving(true);
    try {
      const kept = await saveLook(token, look.id);
      setLook(kept);
      setSaved((prev) => [kept, ...prev.filter((l) => l.id !== kept.id)]);
      toastSuccess('Look Saved', 'You will find it below, any time.');
    } catch (err) {
      toastError('Not Saved', errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function removeLook(target: Look) {
    if (!token || !confirm('Delete this look? This cannot be undone.')) return;
    try {
      await deleteLook(token, target.id);
      setSaved((prev) => prev.filter((l) => l.id !== target.id));
      if (look?.id === target.id) setLook(null);
    } catch (err) {
      toastError('Not Deleted', errorText(err));
    }
  }

  async function wearToday() {
    if (!token || !look) return;
    setWornLookId(look.id);
    try {
      await Promise.all(wornIds.map((id) => logWear(token, id)));
      toastSuccess('Wear Logged', `${wornIds.length} piece${wornIds.length === 1 ? '' : 's'} counted for today.`);
    } catch (err) {
      setWornLookId(null);
      toastError('Not Logged', errorText(err));
    }
  }

  const altText = (l: Look) =>
    `${l.ai_label}: you wearing ${l.layers.filter((layer) => layer.status === 'success').map((layer) => layer.title).join(', ')}`;

  return (
    <AuthGuard>
      <AppShell>
        <div className="flex flex-col gap-8 max-w-6xl mx-auto">
          <header>
            <h1 className="serif text-4xl font-bold">Fitting Room</h1>
            <p className="text-sm text-[#544342] mt-2 max-w-xl leading-relaxed">
              See a whole outfit on yourself before you get dressed, or before you buy the thing you&apos;re missing.
            </p>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-8 items-start">
            {/* Stage */}
            <section aria-label="Your look" className="flex flex-col gap-4 lg:sticky lg:top-6">
              {!photo && !look ? (
                <>
                  {session?.user.is_demo && (
                    <figure className="flex gap-4 items-center bg-white rounded-2xl border border-[#d9c1c0] p-4">
                      <img
                        src={sized(DEMO_LOOK.image_url, 640)}
                        alt={`AI-generated try-on: ${DEMO_LOOK.pieces}`}
                        className="w-[46%] aspect-[3/4] object-cover rounded-xl bg-[#f5ece7] shrink-0"
                      />
                      <figcaption className="flex flex-col gap-2 text-sm text-[#544342] leading-relaxed">
                        <span className="serif text-xl font-bold text-[#1e1b18] leading-snug">Two flat photos, one finished look</span>
                        <span>{DEMO_LOOK.pieces}, both from this wardrobe.</span>
                        <span className="text-xs">AI-generated try-on</span>
                      </figcaption>
                    </figure>
                  )}
                  <PhotoStep onPhoto={addPhoto} />
                </>
              ) : image && look ? (
                <div className={running ? 'opacity-90' : ''}>
                  <BeforeAfter before={running ? undefined : photo?.preview} after={image} alt={altText(look)} label={look.ai_label} />
                </div>
              ) : photo ? (
                <div className="relative rounded-2xl overflow-hidden bg-[#f5ece7] aspect-[3/4]">
                  <img src={photo.preview} alt="Your photo" className="w-full h-full object-contain" />
                </div>
              ) : null}

              {look && (
                <div className="bg-white rounded-2xl border border-[#d9c1c0] p-5 flex flex-col gap-4">
                  <div className="flex justify-between items-baseline">
                    <h2 className="font-semibold">
                      {running ? 'Getting you dressed' : look.status === 'failed' ? "That didn't work" : look.status === 'partial' ? 'Most of it is on' : 'Dressed'}
                    </h2>
                    {running && <span className="text-xs text-[#544342] tabular-nums">{seconds}s</span>}
                  </div>
                  <LayerProgress layers={look.layers} />
                  {look.error_message && <p role="alert" className="text-sm text-red-700">{look.error_message}</p>}

                  {!running && image && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={keepLook}
                        disabled={look.is_saved || saving}
                        className="flex-1 py-2.5 bg-[#380208] text-white rounded-xl text-sm font-semibold hover:bg-[#54161b] disabled:opacity-50 transition-colors"
                      >
                        {look.is_saved ? 'Saved' : saving ? 'Saving...' : 'Save look'}
                      </button>
                      {wornIds.length > 0 && (
                        <button
                          onClick={wearToday}
                          disabled={wornLookId === look.id}
                          className="flex-1 py-2.5 border border-[#d9c1c0] rounded-xl text-sm font-semibold hover:border-[#380208] disabled:opacity-50 transition-colors"
                        >
                          {wornLookId === look.id ? 'Logged for today' : 'Wearing it today'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(photo || look) && !running && (
                <button onClick={changePhoto} className="self-start text-xs font-semibold text-[#544342] underline underline-offset-2 hover:text-[#380208]">
                  Use a different photo
                </button>
              )}
            </section>

            {/* Pieces */}
            <section aria-label="Choose pieces" className="bg-white rounded-2xl border border-[#d9c1c0] p-5 md:p-6 flex flex-col gap-5">
              <div role="tablist" className="grid grid-cols-2 gap-1 p-1 bg-[#fbf2ed] rounded-xl text-sm font-semibold">
                {([['own', 'From my wardrobe'], ['shop', 'From a shop']] as const).map(([id, label]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                    className={`py-2 rounded-lg transition-colors ${tab === id ? 'bg-white shadow-sm text-[#380208]' : 'text-[#544342] hover:text-[#380208]'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {tab === 'own' ? (
                <>
                  <PiecePicker items={wardrobe} loading={loading} pickedIds={pickedIds} onToggle={toggle} />
                  {wardrobe.length > 0 && (
                    <button onClick={wearTheUnworn} className="self-start text-sm font-semibold text-[#380208] underline underline-offset-4 decoration-[#d9c1c0] hover:decoration-[#380208]">
                      Pick the pieces I never wear
                    </button>
                  )}
                </>
              ) : shop ? (
                <PurchaseVerdict {...shop} onRemove={removeShopItem} onRecolor={recolorShopItem} onSkip={skipShopItem} />
              ) : token ? (
                <ShopItemForm
                  token={token}
                  isDemo={session?.user.is_demo}
                  onReady={(item, check, query) => {
                    setShop({ item, check, query, skipped: false });
                    pick({ id: SHOP_ID, category: item.category, name: item.name });
                  }}
                />
              ) : null}

              <div className="border-t border-[#d9c1c0]/60 pt-5 flex flex-col gap-4">
                {picked.length > 0 ? (
                  <ul className="flex flex-wrap gap-2">
                    {picked.map((piece) => (
                      <li key={piece.id}>
                        <button
                          onClick={() => setPicked(picked.filter((p) => p.id !== piece.id))}
                          aria-label={`Take off ${piece.name}`}
                          className="flex items-center gap-2 pl-3 pr-2.5 py-1.5 rounded-full bg-[#fbf2ed] text-xs font-semibold hover:bg-[#efe6e2]"
                        >
                          <span className="max-w-[160px] truncate">{piece.name}</span>
                          <span aria-hidden className="text-[#867272]">×</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-[#867272]">Pick up to {MAX_PIECES} pieces, one of each type.</p>
                )}
                {shop && !pickedIds.has(SHOP_ID) && (
                  <button
                    onClick={() => pick({ id: SHOP_ID, category: shop.item.category, name: shop.item.name })}
                    className="self-start text-sm font-semibold text-[#380208] underline underline-offset-4"
                  >
                    Try on the {shop.item.name} too
                  </button>
                )}
                <button
                  onClick={dressMe}
                  disabled={!photo || picked.length === 0 || running || starting}
                  className="py-4 bg-[#380208] text-white rounded-xl font-semibold hover:bg-[#54161b] disabled:opacity-40 transition-colors"
                >
                  {running || starting ? 'Getting you dressed...' : !photo ? 'Add your photo first' : 'Dress me'}
                </button>
              </div>
            </section>
          </div>

          {saved.length > 0 && (
            <section className="flex flex-col gap-4">
              <h2 className="serif text-2xl font-bold">Saved looks</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {saved.map((l) => (
                  <figure key={l.id} className="flex flex-col gap-2">
                    <img src={l.image_url} alt={altText(l)} loading="lazy" className="w-full aspect-[3/4] object-cover rounded-xl bg-[#f5ece7]" />
                    <figcaption className="flex justify-between gap-2 text-xs text-[#544342]">
                      <span>{l.ai_label}</span>
                      <button onClick={() => removeLook(l)} className="underline underline-offset-2 hover:text-red-700">Delete</button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          <Footer />
        </div>
      </AppShell>
    </AuthGuard>
  );
}
