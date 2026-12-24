'use client';

import { useState, useEffect, useMemo } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { Footer } from '@/components/layout/Footer';
import { AuthGuard } from '@/components/layout/AuthGuard';
import { useAuth } from '@/lib/context/AuthContext';
import { useToast } from '@/lib/context/ToastContext';
import { useOutfits } from '@/lib/context/OutfitsContext';
import { listWardrobeItems } from '@/api/wardrobe.api';
import { shareOutfit, type OutfitRecord } from '@/api/outfits.api';
import { listOccasions, createOccasion, generateCombos, requestVerdict, waitForOutfit } from '@/api/styling.api';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import { seasonNow } from '@/lib/season';
import { favouriteOutfit } from '@/lib/fitting-room';
import { GarmentImage } from '@/components/ui/GarmentImage';
import {
  SparklesIcon,
  FloppyDiskIcon,
  Share01Icon,
  ArrowDown01Icon,
  PlusSignIcon,
  Cancel01Icon,
  Search01Icon,
  UserIcon
} from '@hugeicons/core-free-icons';
import type { WardrobeItem, Occasion, StylingCombo, VerdictResponse } from '@/lib/types';
import { CATEGORY_FILTERS as ITEM_CATEGORIES } from '@/lib/constants';
import { fittingRoomLink } from '@/lib/fitting-room';

const SEASON_CHIPS = ['Autumn', 'Winter', 'Spring', 'Summer'];

function canBuildOutfit(items: WardrobeItem[]) {
  const has = (category: string) => items.some((i) => i.category === category);
  return has('shoes') && (has('dress') || (has('top') && has('bottom')));
}

export default function StylingPage() {
  const { session } = useAuth();
  const { toastSuccess, toastError } = useToast();
  const { saveOutfit, isSaved, getSnapshot } = useOutfits();

  const [wardrobeItems, setWardrobeItems] = useState<WardrobeItem[]>([]);
  const [occasions, setOccasions] = useState<Occasion[]>([]);
  const [selectedOccasion, setSelectedOccasion] = useState<string>('');
  const [selectedSeasons, setSelectedSeasons] = useState<string[]>(() => [seasonNow() ?? 'Summer']);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  
  // Decluttering Filters for 50+ Wardrobe Items
  const [itemSearch, setItemSearch] = useState('');
  const [itemCategoryFilter, setItemCategoryFilter] = useState('All');

  // The pieces the current verdict is about, which may not be what is selected now.
  const [verdictItems, setVerdictItems] = useState<WardrobeItem[]>([]);
  const [verdict, setVerdict] = useState<VerdictResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [generatingCombos, setGeneratingCombos] = useState(false);
  const [rankedCombos, setRankedCombos] = useState<StylingCombo[]>([]);

  const selectedItemsList = wardrobeItems.filter((i) => selectedItems.has(i.id));

  async function handleGenerateTop10Combos() {
    if (!session?.accessToken) return;
    // One piece of each kind only makes one outfit, so look through everything they own instead.
    const oneOfEach = new Set(selectedItemsList.map((i) => i.category)).size === selectedItemsList.length;
    const pieces = oneOfEach ? wardrobeItems : selectedItemsList;
    if (!canBuildOutfit(pieces)) {
      toastError('Not Enough Pieces', 'You need shoes, plus a dress or a top and bottom, to build outfits.');
      return;
    }
    setGeneratingCombos(true);
    try {
      const { outfitId } = await generateCombos(session.accessToken, {
        occasionId: selectedOccasion || undefined,
        items: pieces.map((i) => ({
          id: i.id,
          category: i.category,
          imageUrl: i.image_url,
          colorHex: i.primary_color,
          formalityLevel: i.formality_level,
          seasonTags: i.seasons.map((season) => season.name),
        })),
        targetSeason: selectedSeasons[0],
      });
      const result = await waitForOutfit(session.accessToken, outfitId);
      const combos = result?.rankedCombos ?? [];
      if (result?.status === 'done' && combos.length > 0) {
        setRankedCombos(combos);
        toastSuccess('Outfits Ready', `${combos.length} combination${combos.length === 1 ? '' : 's'}, best first.`);
      } else {
        setRankedCombos([]);
        toastError(
          'No Outfits Yet',
          result ? 'We could not build outfits from these pieces. Please try again.' : 'This is taking too long. Please try again.'
        );
      }
    } catch (err) {
      toastError('Combos Generation Failed', err instanceof Error ? err.message : 'Error generating combinations.');
    } finally {
      setGeneratingCombos(false);
    }
  }

  // Occasion Modal State
  const [showOccasionModal, setShowOccasionModal] = useState(false);
  const [newOccasionName, setNewOccasionName] = useState('');
  const [newOccasionFormality, setNewOccasionFormality] = useState(4);
  const [creatingOccasion, setCreatingOccasion] = useState(false);

  useEffect(() => {
    if (!session?.accessToken) return;
    Promise.all([
      listWardrobeItems(session.accessToken).catch(() => []),
      listOccasions(session.accessToken).catch(() => []),
    ]).then(([items, occ]) => {
      setWardrobeItems(items);
      setOccasions(occ);
      if (items.length) {
        setSelectedItems(new Set(favouriteOutfit(items).map((i) => i.id)));
      }
    });
  }, [session]);

  const pieceName = (id: string) => wardrobeItems.find((i) => i.id === id)?.name;

  function toggleItem(id: string) {
    setSelectedItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    const allIds = wardrobeItems.map((i) => i.id);
    if (selectedItems.size === allIds.length && allIds.length > 0) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(allIds));
    }
  }

  function toggleSeason(s: string) {
    setSelectedSeasons((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  }

  const handleCreateOccasion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.accessToken || !newOccasionName.trim()) return;

    setCreatingOccasion(true);
    try {
      const newOcc = await createOccasion(session.accessToken, {
        name: newOccasionName.trim(),
        formalityLevel: Number(newOccasionFormality),
      });
      toastSuccess('Occasion Created', `"${newOccasionName}" created at Formality Level ${newOccasionFormality}.`);
      setOccasions((prev) => [...prev, newOcc]);
      setSelectedOccasion(newOcc.id);
      setShowOccasionModal(false);
      setNewOccasionName('');
    } catch (err) {
      toastError('Failed to create occasion', err instanceof Error ? err.message : 'Error calling styling service.');
    } finally {
      setCreatingOccasion(false);
    }
  };

  async function handleGenerateCombos() {
    if (!session?.accessToken) return;
    if (selectedItemsList.length === 0) {
      toastError('No items selected', 'Please select at least 1 item from your wardrobe.');
      return;
    }
    setLoading(true);
    setVerdictItems(selectedItemsList);
    try {
      const { outfitId } = await requestVerdict(session.accessToken, {
        occasionId: selectedOccasion || undefined,
        items: selectedItemsList.map((i) => ({
          wardrobeItemId: i.id,
          itemRole: i.category,
          imageUrl: i.image_url,
          colorHex: i.primary_color,
          formalityLevel: i.formality_level,
          seasonTags: i.seasons.map((season) => season.name),
        })),
      });
      setVerdict({ outfitId, status: 'processing', score: 0, verdictText: 'Looking at how these pieces work together...' });

      const result = await waitForOutfit(session.accessToken, outfitId);
      setVerdict(result);
      if (result?.status === 'done') {
        toastSuccess('AI Verdict Complete', 'Outfit harmony score calculated.');
      } else {
        toastError('No Verdict', result ? 'The style check could not finish. Please try again.' : 'This is taking too long. Please try again.');
      }
    } catch (err) {
      setVerdict(null);
      toastError('AI Verdict Failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function saveCurrentOutfit(): Promise<OutfitRecord> {
    if (!verdict || !parsedVerdict) throw new Error('Run the AI verdict first.');
    return (
      getSnapshot(verdict.outfitId) ??
      saveOutfit({
        outfit_id: verdict.outfitId,
        name: `Ensemble (${score}%)`,
        score,
        verdict: parsedVerdict.verdict,
        visual_notes: parsedVerdict.visualNotes,
        items: verdictItems.map((i) => ({
          wardrobe_item_id: i.id,
          name: i.name,
          image_url: i.image_url,
          category: i.category,
          color_hex: i.primary_color,
          formality_level: i.formality_level,
        })),
      })
    );
  }

  async function handleSave() {
    try {
      await saveCurrentOutfit();
      toastSuccess('Outfit Saved', 'Find it on the Outfits page.');
    } catch (err) {
      toastError('Save Failed', err instanceof Error ? err.message : 'Could not save outfit.');
    }
  }

  async function handleShare() {
    if (!session?.accessToken) return;
    try {
      const url = await shareOutfit(session.accessToken, await saveCurrentOutfit());
      await navigator.clipboard.writeText(url);
      toastSuccess('Share Link Copied', 'Anyone with the link can now see this look.');
    } catch (err) {
      toastError('Share Failed', err instanceof Error ? err.message : 'Could not create a link.');
    }
  }

  const parsedVerdict = useMemo(() => {
    if (!verdict) return null;
    const rawAi = (verdict as any)?.aiVerdict ?? (verdict as any)?.body?.aiVerdict ?? null;
    let verdictStatus: string | undefined = rawAi?.verdict;
    let visualNotes: string | undefined = rawAi?.visualNotes;
    let score = rawAi?.confidence ?? verdict?.score ?? 0;
    const patternClash = rawAi?.patternClash ?? false;
    const colourClash = rawAi?.colourClash ?? false;

    // When reading straight from aiVerdict, confidence is the AI's confidence in
    // its verdict, not a harmony score — convert it so "% Harmony" agrees with the badge.
    if (rawAi && verdictStatus) {
      if (verdictStatus === 'doesnt_work') {
        score = Math.max(0, 100 - score);
      } else if (verdictStatus === 'partially_works') {
        score = Math.min(85, Math.round(score * 0.6));
      }
    }

    const rawText = verdict?.verdictText || '';
    if (!verdictStatus && rawText) {
      if (rawText.startsWith('works:')) {
        verdictStatus = 'works';
        visualNotes = rawText.replace(/^works:\s*/i, '');
      } else if (rawText.startsWith('doesnt_work:')) {
        verdictStatus = 'doesnt_work';
        visualNotes = rawText.replace(/^doesnt_work:\s*/i, '');
      } else if (rawText.startsWith('partially_works:')) {
        verdictStatus = 'partially_works';
        visualNotes = rawText.replace(/^partially_works:\s*/i, '');
      } else {
        visualNotes = rawText;
      }
    }

    // Only surface a verdict (and its clash flags) when the AI actually returned one —
    // never invent a "clashes" state for processing/failed/empty verdicts.
    if (!verdictStatus) return null;

    return {
      verdict: verdictStatus,
      visualNotes: visualNotes || 'Outfit composition analyzed.',
      score,
      patternClash,
      colourClash,
    };
  }, [verdict]);

  const score = parsedVerdict?.score ?? 0;

  // Decluttered Wardrobe List (Search + Category Filtered)
  const filteredWardrobeItems = useMemo(() => {
    return wardrobeItems.filter((item) => {
      const matchesCat =
        itemCategoryFilter === 'All' || item.category?.toLowerCase() === itemCategoryFilter.toLowerCase();
      const matchesSearch =
        !itemSearch.trim() ||
        item.name.toLowerCase().includes(itemSearch.toLowerCase()) ||
        item.brand?.toLowerCase().includes(itemSearch.toLowerCase());
      return matchesCat && matchesSearch;
    });
  }, [wardrobeItems, itemCategoryFilter, itemSearch]);

  return (
    <AuthGuard>
      <AppShell>
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase text-[#867272]">
                <span className="w-6 h-px bg-[#d9c1c0]" />
                Mix and match
              </div>
              <h1 className="serif text-4xl font-bold text-[#1e1b18] mt-1">Outfit Builder</h1>
              <p className="text-sm text-[#544342] max-w-lg leading-relaxed">
                Pick a few pieces and see if they work together.
              </p>
            </div>

            <button
              onClick={() => setShowOccasionModal(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#d9c1c0] text-xs font-semibold uppercase tracking-wider text-[#1e1b18] bg-white hover:border-[#380208] transition-colors"
            >
              <HugeiconsIcon icon={PlusSignIcon} size={14} /> Create Occasion
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-8">
            {/* Left Panel */}
            <div className="flex flex-col gap-6">
              <div className="flex items-end gap-5 flex-wrap">
                <div className="flex flex-col gap-1.5">
                  <label className="eyebrow">Occasion Context</label>
                  <div className="relative inline-flex items-center">
                    <select
                      className="appearance-none py-3 pr-10 pl-4 border-2 border-[#d9c1c0] rounded-xl text-base font-semibold text-[#1e1b18] bg-white cursor-pointer min-w-[220px] outline-none focus:border-[#380208] shadow-sm"
                      value={selectedOccasion}
                      onChange={(e) => setSelectedOccasion(e.target.value)}
                      style={{ color: '#1e1b18', backgroundColor: '#ffffff' }}
                    >
                      <option value="" style={{ color: '#1e1b18', backgroundColor: '#ffffff' }}>No occasion, just everyday</option>
                      {occasions.map((o: any, idx: number) => {
                        const occId = o.id || o._id || o.props?.id || `occ-opt-${idx}`;
                        const occName = o.name || o.props?.name || 'Unnamed Occasion';
                        const occLevel = o.formalityLevel ?? o.props?.formalityLevel ?? 1;
                        return (
                          <option
                            key={occId}
                            value={occId}
                            style={{ color: '#1e1b18', backgroundColor: '#ffffff' }}
                          >
                            {occName} (Level {occLevel}/5)
                          </option>
                        );
                      })}
                    </select>
                    <HugeiconsIcon icon={ArrowDown01Icon} size={16} className="absolute right-3 pointer-events-none text-[#544342]" />
                  </div>
                </div>

                <div className="flex gap-2 mb-0.5">
                  {SEASON_CHIPS.map((s) => (
                    <button
                      key={s}
                      className={`px-4 py-2 rounded-full border text-xs font-semibold uppercase tracking-wider transition-colors ${
                        selectedSeasons.includes(s)
                          ? 'bg-[#1e1b18] text-white border-[#1e1b18]'
                          : 'bg-white text-[#544342] border-[#d9c1c0] hover:border-[#1e1b18]'
                      }`}
                      onClick={() => toggleSeason(s)}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Outfit Canvas Display */}
              <div className="bg-[#fbf2ed] rounded-2xl p-8 min-h-[340px] flex items-center justify-center relative border border-[#d9c1c0]/40 shadow-inner">
                {selectedItemsList.length === 0 ? (
                  <p className="text-sm text-[#867272] italic">Select items below to compose your outfit</p>
                ) : (
                  <div className="flex gap-4 flex-wrap justify-center items-start max-h-[460px] overflow-y-auto pr-1 w-full">
                    {selectedItemsList.map((item, i) => (
                      <motion.div
                        key={item.id || `item-canvas-${i}`}
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ delay: i * 0.05 }}
                        className="w-36 bg-white rounded-xl shadow-lg border border-[#d9c1c0] p-2 flex flex-col gap-2 relative group"
                      >
                        <div className="aspect-[3/4] rounded-lg overflow-hidden bg-[#f5ece7]">
                          <GarmentImage
                            src={item.image_url}
                            width={200}
                            alt={item.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="px-1 pb-1">
                          <p className="serif text-xs font-bold text-[#1e1b18] truncate">{item.name}</p>
                          <p className="text-[10px] text-[#867272] capitalize">{item.category}</p>
                        </div>
                        <button
                          onClick={() => toggleItem(item.id)}
                          className="absolute -top-2 -right-2 bg-red-600 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity shadow-md"
                        >
                          <HugeiconsIcon icon={Cancel01Icon} size={10} />
                        </button>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>

              {/* Decluttered Wardrobe Picker with Search & Filter Tabs */}
              <div className="flex flex-col gap-3 bg-white rounded-2xl border border-[#d9c1c0] p-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#d9c1c0]/40 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="eyebrow">Select Wardrobe Items</span>
                    <span className="text-xs font-bold bg-[#380208] text-white px-2 py-0.5 rounded-full">
                      {selectedItems.size} Selected
                    </span>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-[#544342] cursor-pointer ml-1">
                      <input
                        type="checkbox"
                        checked={wardrobeItems.length > 0 && selectedItems.size === wardrobeItems.length}
                        onChange={toggleSelectAll}
                        className="accent-[#380208] w-4 h-4 cursor-pointer"
                      />
                      Select All
                    </label>
                    {selectedItems.size > 0 && (
                      <button
                        onClick={() => setSelectedItems(new Set())}
                        className="text-xs font-semibold text-[#867272] hover:text-[#380208] transition-colors hover:underline underline-offset-2"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div className="relative flex-1 max-w-xs">
                    <HugeiconsIcon icon={Search01Icon} size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#867272]" />
                    <input
                      type="text"
                      placeholder="Search items..."
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 border border-[#d9c1c0] rounded-lg text-xs outline-none focus:border-[#380208]"
                    />
                  </div>
                </div>

                {/* Category Tabs */}
                <div className="flex gap-2 overflow-x-auto scroll-touch pb-1">
                  {ITEM_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setItemCategoryFilter(cat)}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                        itemCategoryFilter === cat
                          ? 'bg-[#380208] text-white'
                          : 'bg-[#fbf2ed] text-[#544342] hover:bg-[#d9c1c0]/50'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Grid View */}
                {filteredWardrobeItems.length === 0 ? (
                  <p className="text-xs text-[#867272] italic py-4 text-center">No wardrobe items match your filter.</p>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-8 gap-2 md:gap-3 max-h-72 overflow-y-auto pr-1 pt-2 content-start auto-rows-[96px] md:auto-rows-[112px]">
                    {filteredWardrobeItems.map((item, idx) => (
                      <button
                        key={item.id || `wardrobe-pick-${idx}`}
                        className={`w-full h-full min-h-0 rounded-xl border-2 overflow-hidden transition-all relative ${
                          selectedItems.has(item.id)
                            ? 'border-[#380208] ring-2 ring-[#380208]/30'
                            : 'border-transparent opacity-75 hover:opacity-100'
                        }`}
                        onClick={() => toggleItem(item.id)}
                        title={item.name}
                      >
                        <GarmentImage
                          src={item.image_url}
                          width={200}
                          alt={item.name}
                          className="w-full h-full object-cover"
                        />
                        {selectedItems.has(item.id) && (
                          <div className="absolute inset-0 bg-[#380208]/20 flex items-center justify-center">
                            <span className="w-5 h-5 bg-[#380208] text-white rounded-full text-[10px] font-bold grid place-items-center">
                              ✓
                            </span>
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Panel — AI Verdict & Actions */}
            <div className="flex flex-col gap-4">
              <div className="bg-[#380208] text-white rounded-2xl p-6 flex flex-col gap-5 shadow-xl">
                <div className="flex justify-between items-center border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-white/80">
                    <HugeiconsIcon icon={SparklesIcon} size={14} className="text-amber-300" />
                    <span>AI Advisor Verdict</span>
                  </div>
                  <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider capitalize">
                    {verdict?.status || 'Idle'}
                  </span>
                </div>

                {/* Score + Verdict Badge */}
                <div className="flex items-end justify-between gap-3">
                  <div className="flex items-baseline gap-1">
                    <span className="serif text-6xl font-bold leading-none">{score}</span>
                    <span className="text-lg opacity-70">%</span>
                  </div>
                  {parsedVerdict?.verdict && (
                    <span className={`px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                      parsedVerdict.verdict === 'works' ? 'bg-emerald-500/20 text-emerald-300' :
                      parsedVerdict.verdict === 'partially_works' ? 'bg-amber-500/20 text-amber-300' :
                      'bg-red-500/20 text-red-300'
                    }`}>
                      {parsedVerdict.verdict === 'works' ? '✓ Works' :
                       parsedVerdict.verdict === 'partially_works' ? '~ Partial' :
                       '✗ Clashes'}
                    </span>
                  )}
                </div>

                {/* Visual Notes */}
                {verdict?.status === 'processing' ? (
                  <p className="text-sm leading-relaxed text-white/70">
                    {verdict.verdictText || 'Looking at how these pieces work together...'}
                  </p>
                ) : verdict?.status === 'failed' ? (
                  <p className="text-sm leading-relaxed text-white/70">
                    {verdict.verdictText || 'The style check could not finish. Please try again.'}
                  </p>
                ) : parsedVerdict?.visualNotes ? (
                  <p className="text-sm leading-relaxed text-white/90">
                    {parsedVerdict.visualNotes}
                  </p>
                ) : (
                  <p className="text-sm text-white/60 italic">
                    Select wardrobe items and run analysis to get AI verdict.
                  </p>
                )}

                {/* Clash Indicators — only when the AI actually flagged a clash */}
                {(parsedVerdict?.patternClash || parsedVerdict?.colourClash) && (
                  <div className="flex gap-3 flex-wrap">
                    {parsedVerdict.patternClash && (
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-red-500/20 text-red-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                        Pattern Clash
                      </div>
                    )}
                    {parsedVerdict.colourClash && (
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-red-500/20 text-red-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                        Colour Clash
                      </div>
                    )}
                  </div>
                )}

                {verdict?.status === 'processing' && (
                  <div className="flex items-center gap-2 text-xs text-amber-200 animate-pulse">
                    <div className="w-2 h-2 rounded-full bg-amber-400" />
                    <span>This usually takes under a minute...</span>
                  </div>
                )}
              </div>

              <button
                className={`w-full py-4 bg-[#380208] text-white rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-[#54161b] transition-all shadow-md shadow-[#380208]/20 ${
                  loading ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                }`}
                onClick={handleGenerateCombos}
                disabled={loading}
              >
                <HugeiconsIcon icon={SparklesIcon} size={16} /> {loading ? 'Evaluating AI Verdict...' : 'Run Single Ensemble AI Verdict'}
              </button>

              <Link
                href={fittingRoomLink(selectedItemsList.map((i) => i.id))}
                className="w-full py-3.5 border border-[#380208] text-[#380208] rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-[#380208] hover:text-white transition-colors"
              >
                <HugeiconsIcon icon={UserIcon} size={16} /> See it on me
              </Link>

              <button
                className={`w-full py-3.5 bg-[#54161b] text-white rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-[#380208] transition-all shadow-md ${
                  generatingCombos ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                }`}
                onClick={handleGenerateTop10Combos}
                disabled={generatingCombos}
              >
                <HugeiconsIcon icon={SparklesIcon} size={16} /> {generatingCombos ? 'Building outfits...' : 'Build my best outfits'}
              </button>

              <button
                className={`w-full py-3.5 border rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
                  !parsedVerdict || !verdict
                    ? 'border-[#d9c1c0]/40 text-[#867272]/50 bg-gray-50/50 opacity-40 cursor-not-allowed'
                    : isSaved(verdict.outfitId)
                      ? 'border-emerald-300 text-emerald-700 bg-emerald-50 cursor-default'
                      : 'border-[#d9c1c0] text-[#1e1b18] bg-white hover:border-[#380208] cursor-pointer'
                }`}
                disabled={!parsedVerdict}
                onClick={handleSave}
              >
                <HugeiconsIcon icon={FloppyDiskIcon} size={16} />
                {verdict?.outfitId && isSaved(verdict.outfitId) ? '✓ Saved to Archive' : 'Save Outfit to Archive'}
              </button>

              <button
                className="w-full py-3 border border-[#d9c1c0] rounded-xl text-xs font-medium flex items-center justify-center gap-2 text-[#544342] bg-transparent hover:text-[#380208] transition-colors disabled:opacity-40"
                disabled={!parsedVerdict}
                onClick={handleShare}
              >
                <HugeiconsIcon icon={Share01Icon} size={14} /> Share Lookbook URL
              </button>
            </div>
          </div>

          {/* Top 10 Ranked Outfit Combos Section */}
          {rankedCombos.length > 0 && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-6 pt-6 border-t border-[#d9c1c0]">
              <div className="flex justify-between items-center">
                <div>
                  <span className="eyebrow">Ranked for you</span>
                  <h2 className="serif text-3xl font-bold text-[#1e1b18] mt-0.5">Your Best Outfits</h2>
                </div>
                <span className="text-xs font-bold bg-[#380208] text-white px-3 py-1 rounded-full">
                  {rankedCombos.length} Outfits
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {rankedCombos.map((combo, idx) => {
                  const items = combo.items || [];
                  const finalScore = combo.finalScore ?? combo.score ?? combo.visualScore ?? 0;
                  return (
                    <motion.div
                      key={combo.comboId || idx}
                      className="bg-white rounded-2xl border border-[#d9c1c0] p-5 shadow-sm flex flex-col gap-4 hover:shadow-xl hover:-translate-y-1 transition-all group overflow-hidden"
                      initial={{ opacity: 0, y: 24, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ delay: idx * 0.08, type: 'spring', stiffness: 120, damping: 18 }}
                    >
                      {/* Header */}
                      <div className="flex items-center justify-between gap-2 border-b border-[#d9c1c0]/40 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="w-9 h-9 rounded-full bg-[#380208] text-white text-xs font-bold grid place-items-center shadow-md">
                            {idx + 1}
                          </span>
                          <span className="eyebrow">Outfit #{idx + 1}</span>
                        </div>
                        <div className="flex items-baseline gap-0.5">
                          <span className="serif text-2xl font-bold text-[#380208]">{Math.round(finalScore)}</span>
                          <span className="text-[11px] text-[#867272]">%</span>
                        </div>
                      </div>

                      {/* Items grouped together */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {items.map((item, itemIdx) => (
                          <div key={itemIdx} className="flex flex-col gap-1">
                            <div className="aspect-[3/4] rounded-lg overflow-hidden bg-[#f5ece7] border border-[#d9c1c0]/40 shadow-sm">
                              <GarmentImage
                                src={item.imageUrl}
                                width={200}
                                alt={pieceName(item.id) ?? item.category}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                              />
                            </div>
                            <p className="text-[10px] text-[#867272] capitalize text-center truncate">
                              {item.category}
                            </p>
                          </div>
                        ))}
                      </div>

                      {/* AI verdict for this combo */}
                      {combo.visualNotes && (
                        <p className="text-xs text-[#544342] leading-relaxed bg-[#fbf2ed] rounded-lg p-3 border border-[#d9c1c0]/30">
                          {combo.visualNotes}
                        </p>
                      )}

                      {/* Verdict badges */}
                      <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-[#d9c1c0]/40">
                        {combo.confirmed !== undefined && (
                          <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                            combo.confirmed ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-600 border-red-200'
                          }`}>
                            {combo.confirmed ? '✓ Confirmed' : '✗ Questionable'}
                          </span>
                        )}
                        {combo.visualScore !== undefined && (
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#fbf2ed] text-[#380208] border border-[#d9c1c0]/40">
                            Visual {Math.round(combo.visualScore)}%
                          </span>
                        )}
                        {combo.score !== undefined && combo.finalScore !== undefined && (
                          <span className="text-[10px] text-[#867272] font-semibold">
                            Colour, season and formality {Math.round(combo.score)}%
                          </span>
                        )}
                      </div>
                      <Link
                        href={fittingRoomLink(items.map((item) => item.id))}
                        className="mt-auto w-full py-3 bg-[#380208] text-white rounded-xl text-xs font-semibold uppercase tracking-wider text-center hover:bg-[#54161b] transition-colors"
                      >
                        See it on me
                      </Link>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* Create Occasion Modal */}
          <AnimatePresence>
            {showOccasionModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  className="bg-white rounded-2xl p-6 md:p-8 max-w-md w-full shadow-2xl border border-[#d9c1c0] flex flex-col gap-6"
                >
                  <div className="flex justify-between items-center border-b border-[#d9c1c0]/50 pb-4">
                    <div>
                      <span className="eyebrow">Styling Service</span>
                      <h2 className="serif text-2xl font-bold text-[#1e1b18]">New Occasion</h2>
                    </div>
                    <button onClick={() => setShowOccasionModal(false)} className="text-[#867272] hover:text-[#380208]">
                      <HugeiconsIcon icon={Cancel01Icon} size={20} />
                    </button>
                  </div>

                  <form onSubmit={handleCreateOccasion} className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-semibold text-[#544342]">Occasion Name *</label>
                      <input
                        type="text"
                        value={newOccasionName}
                        onChange={(e) => setNewOccasionName(e.target.value)}
                        placeholder="e.g. Gallery Opening Gala"
                        className="py-2.5 border-b border-[#d9c1c0] bg-transparent text-sm text-[#1e1b18] outline-none focus:border-[#380208]"
                        required
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-semibold text-[#544342]">Formality Level (1: Casual → 5: Black Tie)</label>
                      <input
                        type="number"
                        min="1"
                        max="5"
                        value={newOccasionFormality}
                        onChange={(e) => setNewOccasionFormality(Number(e.target.value))}
                        className="py-2.5 border-b border-[#d9c1c0] bg-transparent text-sm text-[#1e1b18] outline-none focus:border-[#380208]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={creatingOccasion}
                      className="w-full py-3.5 bg-[#380208] text-white rounded-lg text-xs font-semibold uppercase tracking-wider hover:bg-[#54161b] transition-all shadow-md shadow-[#380208]/20 disabled:opacity-50 mt-2"
                    >
                      {creatingOccasion ? 'Creating...' : 'Create Occasion →'}
                    </button>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          <Footer />
        </motion.div>
      </AppShell>
    </AuthGuard>
  );
}
