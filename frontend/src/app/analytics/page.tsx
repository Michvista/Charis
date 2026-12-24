'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { Footer } from '@/components/layout/Footer';
import { AuthGuard } from '@/components/layout/AuthGuard';
import { useAuth } from '@/lib/context/AuthContext';
import { fetchAnalyticsOverview } from '@/api/analytics.api';
import { listSkippedPurchases, type SkippedSummary } from '@/api/tryon.api';
import { listWardrobeItems } from '@/api/wardrobe.api';
import { motion } from 'framer-motion';
import { TrendingUp, BankIcon, PieChart01Icon, Analytics01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { GarmentImage } from '@/components/ui/GarmentImage';
import { ITEM_CATEGORIES } from '@/lib/constants';
import type { AnalyticsOverview, WardrobeItem } from '@/lib/types';

// The chart library is large, so it loads only once there is something to draw.
const loadingChart = () => (
  <div className="h-72 flex items-center justify-center">
    <div className="w-8 h-8 border-2 border-[#380208] border-t-transparent rounded-full animate-spin" />
  </div>
);
const CategoryChart = dynamic(() => import('@/components/analytics/Charts').then((m) => m.CategoryChart), { ssr: false, loading: loadingChart });
const WearChart = dynamic(() => import('@/components/analytics/Charts').then((m) => m.WearChart), { ssr: false, loading: loadingChart });

const WEEKS_SHOWN = 8;

/** The last few Mondays with the ISO week key the analytics API uses, e.g. "2026-W05". */
function recentWeeks(): Array<{ key: string; label: string }> {
  const monday = new Date();
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

  return Array.from({ length: WEEKS_SHOWN }, (_, i) => {
    const start = new Date(monday);
    start.setDate(monday.getDate() - 7 * (WEEKS_SHOWN - 1 - i));
    // The week belongs to the year its Thursday falls in.
    const thursday = new Date(start);
    thursday.setDate(start.getDate() + 3);
    const dayOfYear = Math.round((thursday.getTime() - new Date(thursday.getFullYear(), 0, 1, 12).getTime()) / 86_400_000);
    const week = Math.floor(dayOfYear / 7) + 1;
    return {
      key: `${thursday.getFullYear()}-W${String(week).padStart(2, '0')}`,
      label: start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    };
  });
}

export default function AnalyticsPage() {
  const { session } = useAuth();
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [skipped, setSkipped] = useState<SkippedSummary | null>(null);
  const [wardrobeItems, setWardrobeItems] = useState<WardrobeItem[]>([]);

  useEffect(() => {
    if (!session?.accessToken) return;
    listSkippedPurchases(session.accessToken).then(setSkipped).catch(() => {});
    Promise.all([
      fetchAnalyticsOverview(session.accessToken).catch(() => null),
      listWardrobeItems(session.accessToken).catch(() => []),
    ]).then(([data, items]) => {
      if (data) setAnalytics(data);
      setWardrobeItems(Array.isArray(items) ? items : []);
    });
  }, [session]);

  // Real wardrobe calculations
  const totalValue = wardrobeItems.reduce(
    (sum, item) => sum + (item.purchase_price ? parseFloat(item.purchase_price) : 0),
    0
  );
  const mostWorn = [...wardrobeItems].sort((a, b) => (b.times_worn || 0) - (a.times_worn || 0))[0];
  const mostWornCpw =
    mostWorn?.purchase_price && (mostWorn.times_worn || 0) > 0
      ? (parseFloat(mostWorn.purchase_price) / mostWorn.times_worn).toFixed(2)
      : null;

  // Category breakdown for Radar Chart
  const categoryCountMap: Record<string, number> = {};
  wardrobeItems.forEach((i) => {
    const cat = i.category?.toLowerCase() || 'other';
    categoryCountMap[cat] = (categoryCountMap[cat] || 0) + 1;
  });

  const categories = ITEM_CATEGORIES.map((cat) => ({ subject: cat, value: categoryCountMap[cat] || 0 }));

  const wearsByWeek = new Map(analytics?.wear_frequency.map((w) => [w.week, w.count]));
  const barData = recentWeeks().map(({ key, label }) => ({ week: label, count: wearsByWeek.get(key) ?? 0 }));
  const busiest = barData.reduce((m, d) => (d.count > m.count ? d : m), barData[0]);

  const hasAnyWear = barData.some((d) => d.count > 0);

  return (
    <AuthGuard>
      <AppShell>
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-8">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase text-[#867272]">
              <span className="w-6 h-px bg-[#d9c1c0]" />
              Sartorial Intelligence
            </div>
            <h1 className="serif text-4xl font-bold text-[#1e1b18] mt-1">Wardrobe Intelligence</h1>
            <p className="text-sm text-[#544342]">
              A quantitative perspective on your collection's value and what you actually wear.
            </p>
          </div>

          {/* Stat Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1.4fr] gap-6">
            <div className="bg-white rounded-2xl p-6 border border-[#d9c1c0] shadow-sm flex flex-col justify-between gap-4">
              <div className="flex justify-between items-center border-b border-[#d9c1c0]/40 pb-3">
                <span className="eyebrow">Collection Valuation</span>
                <HugeiconsIcon icon={BankIcon} size={20} className="text-[#380208]" />
              </div>
              <div>
                <p className="serif text-5xl font-bold text-[#1e1b18] leading-none">
                  ${totalValue.toLocaleString('en-US', { minimumFractionDigits: 0 })}
                </p>
                <p className="text-xs text-[#544342] flex items-center gap-1 mt-3">
                  <HugeiconsIcon icon={TrendingUp} size={14} className="text-emerald-700" />
                  <span className="font-semibold text-emerald-800">Based on {wardrobeItems.length} garments</span>
                </p>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-6 border border-[#d9c1c0] shadow-sm flex flex-col justify-between gap-4">
              <span className="eyebrow border-b border-[#d9c1c0]/40 pb-3">Money you didn&apos;t spend</span>
              <div>
                <p className="serif text-5xl font-bold text-emerald-900 leading-none">
                  ${Number(skipped?.total ?? 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}
                </p>
                <p className="text-xs text-[#544342] mt-3">
                  {skipped?.count
                    ? `${skipped.count} thing${skipped.count === 1 ? '' : 's'} you checked and left in the shop`
                    : <Link href="/fitting-room" className="underline underline-offset-2">Check something before you buy it</Link>}
                </p>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-6 border border-[#d9c1c0] shadow-sm flex flex-col justify-between gap-4 md:col-span-2 xl:col-span-1">
              <span className="eyebrow border-b border-[#d9c1c0]/40 pb-3">Most Worn Piece</span>
              {mostWorn?.times_worn ? (
                <div className="flex justify-between items-center gap-4">
                  <div>
                    <p className="serif text-2xl font-bold text-[#1e1b18]">{mostWorn.name}</p>
                    <p className="text-xs text-[#544342] mt-1">
                      Worn {mostWorn.times_worn ?? 0} times
                      {mostWornCpw && (
                        <> · Cost per wear: <span className="font-bold text-[#380208]">${mostWornCpw}</span></>
                      )}
                    </p>
                  </div>
                  <div className="w-28 h-28 rounded-xl overflow-hidden shrink-0 bg-[#f5ece7] shadow-inner">
                    <GarmentImage
                      src={mostWorn.image_url}
                      width={112}
                      alt={mostWorn.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#867272] italic">No wear logs yet. Log a wear in your Library to track data.</p>
              )}
            </div>
          </div>

          {/* Charts Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Radar Category Distribution */}
            <div className="bg-white rounded-2xl p-6 border border-[#d9c1c0] shadow-sm flex flex-col gap-4">
              <div className="flex justify-between items-center border-b border-[#d9c1c0]/40 pb-3">
                <span className="eyebrow">Category Distribution</span>
                <HugeiconsIcon icon={PieChart01Icon} size={18} className="text-[#380208]" />
              </div>

              <CategoryChart data={categories} />
              <p className="flex gap-x-4 gap-y-1 flex-wrap justify-center border-t border-[#d9c1c0]/40 pt-3 text-xs text-[#544342]">
                {categories.map((c) => (
                  <span key={c.subject} className="capitalize">{c.subject}: <b>{c.value}</b></span>
                ))}
              </p>
            </div>

            {/* Wear Frequency Bar Chart */}
            <div className="bg-white rounded-2xl p-6 border border-[#d9c1c0] shadow-sm flex flex-col gap-4">
              <div className="flex justify-between items-center border-b border-[#d9c1c0]/40 pb-3">
                <span className="eyebrow">Wears per week</span>
                {hasAnyWear && (
                  <span className="text-xs font-bold text-[#380208]">Busiest: week of {busiest.week} ({busiest.count})</span>
                )}
              </div>

              {!hasAnyWear ? (
                <div className="h-72 flex flex-col items-center justify-center text-center gap-2">
                  <HugeiconsIcon icon={Analytics01Icon} size={36} className="text-[#d9c1c0]" />
                  <p className="text-xs text-[#867272] italic">No wears logged in the last eight weeks. Log one in your Library.</p>
                </div>
              ) : (
                <WearChart data={barData} />
              )}
            </div>
          </div>

          <Footer />
        </motion.div>
      </AppShell>
    </AuthGuard>
  );
}
