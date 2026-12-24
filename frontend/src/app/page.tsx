'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowRight01Icon,
  ThermometerIcon,
  RefreshIcon,
  SparklesIcon,
  Book01Icon,
  TShirtIcon,
  HangerIcon,
  UserGroupIcon,
  Analytics01Icon,
  PlusSignIcon
} from '@hugeicons/core-free-icons';
import { GarmentImage } from '@/components/ui/GarmentImage';
import { useAuth } from '@/lib/context/AuthContext';
import { listWardrobeItems } from '@/api/wardrobe.api';
import { DemoButton } from '@/components/landing/DemoButton';
import { LandingSections } from '@/components/landing/LandingSections';
import { DemoBanner } from '@/components/layout/DemoBanner';
import { seasonNow } from '@/lib/season';
import type { WardrobeItem } from '@/lib/types';

type TodaySuggestion = {
  title: string;
  detail: string;
};

function weatherCondition(code: number): string {
  if (code === 0) return 'clear sky';
  if (code <= 3) return 'partly cloudy';
  if (code <= 48) return 'foggy';
  if (code <= 67) return 'rainy';
  if (code <= 77) return 'snowy';
  if (code <= 82) return 'rain showers';
  if (code <= 99) return 'stormy';
  return 'cloudy';
}

export default function HomePage() {
  const router = useRouter();
  const { session, isLoading } = useAuth();

  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(true);
  const [suggestion, setSuggestion] = useState<TodaySuggestion | null>(null);
  const [weather, setWeather] = useState<string | null>(null);
  const [loadingSuggestion, setLoadingSuggestion] = useState(false);

  // Get coordinates + a human-readable location label (city, region, country).
  // Browser geolocation first for coords; ipwho.is provides the label and a fallback.
  const getCoordinates = async (): Promise<{ latitude: number; longitude: number; locationLabel: string } | null> => {
    let coords: { latitude: number; longitude: number } | null = null;

    if (typeof window !== 'undefined' && 'geolocation' in navigator) {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000, maximumAge: 600000 });
        });
        coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      } catch {}
    }

    let locationLabel = 'your location';
    try {
      const res = await fetch('https://ipwho.is/');
      if (res.ok) {
        const data = await res.json();
        const parts = [data?.city, data?.region, data?.country].filter((v) => typeof v === 'string' && v);
        if (parts.length) locationLabel = parts.join(', ');
        if (!coords && typeof data?.latitude === 'number' && typeof data?.longitude === 'number') {
          coords = { latitude: data.latitude, longitude: data.longitude };
        }
      }
    } catch {}

    if (!coords) return null;
    return { ...coords, locationLabel };
  };

  const getWeather = async () => {
    const coords = await getCoordinates();
    if (!coords) return null;
    const { latitude, longitude, locationLabel: location } = coords;
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code`
    );
    const current = res.ok ? (await res.json()).current : null;
    if (typeof current?.temperature_2m !== 'number') return null;
    const celsius = Math.round(current.temperature_2m);
    setWeather(`${celsius}°C · ${location}`);
    return { celsius, condition: weatherCondition(current.weather_code ?? 0), latitude };
  };

  const suggestToday = async (wardrobe: WardrobeItem[]) => {
    setLoadingSuggestion(true);
    try {
      const now = await getWeather().catch(() => null);
      const res = await fetch('/api/today-suggestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          localTime: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          celsius: now?.celsius,
          condition: now?.condition,
          season: now && seasonNow(now.latitude),
          wardrobe: wardrobe.map((item) => ({ name: item.name, category: item.category })),
        }),
      });
      if (res.ok) setSuggestion(await res.json());
    } catch {
      // The card just stays as it was.
    } finally {
      setLoadingSuggestion(false);
    }
  };

  useEffect(() => {
    if (!session?.accessToken) {
      setLoadingItems(false);
      suggestToday([]);
      return;
    }
    setLoadingItems(true);
    listWardrobeItems(session.accessToken)
      .catch(() => [])
      .then((items) => {
        setItems(items);
        setLoadingItems(false);
        return suggestToday(items);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  return (
    <div className="min-h-screen bg-[#fff8f5] text-[#1e1b18] flex flex-col font-sans selection:bg-[#380208] selection:text-white">
      {/* Editorial Header */}
      <header className="w-full border-b border-[#d9c1c0]/50 bg-[#fff8f5]/90 backdrop-blur-md sticky top-0 z-50 px-8 py-4 flex justify-between items-center">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => router.push('/')}>
          <span className="serif text-3xl font-bold tracking-tight text-[#380208]">CHARIS</span>
          <span className="text-xs uppercase tracking-widest text-[#867272] border-l border-[#d9c1c0] pl-3 py-0.5">
            Wardrobe OS
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-[#544342]">
          <button onClick={() => router.push('/wardrobe')} className="hover:text-[#380208] transition-colors flex items-center gap-1.5">
            <HugeiconsIcon icon={Book01Icon} size={16} /> Library
          </button>
          <button onClick={() => router.push('/styling')} className="hover:text-[#380208] transition-colors flex items-center gap-1.5">
            <HugeiconsIcon icon={TShirtIcon} size={16} /> Styling
          </button>
          <button onClick={() => router.push('/fitting-room')} className="hover:text-[#380208] transition-colors flex items-center gap-1.5">
            <HugeiconsIcon icon={HangerIcon} size={16} /> Fitting Room
          </button>
          <button onClick={() => router.push('/social')} className="hover:text-[#380208] transition-colors flex items-center gap-1.5">
            <HugeiconsIcon icon={UserGroupIcon} size={16} /> Lookbook
          </button>
          <button onClick={() => router.push('/analytics')} className="hover:text-[#380208] transition-colors flex items-center gap-1.5">
            <HugeiconsIcon icon={Analytics01Icon} size={16} /> Analytics
          </button>
        </nav>

        <div className="flex items-center gap-4">
          {session ? (
            <button
              onClick={() => router.push('/wardrobe')}
              className="px-5 py-2 bg-[#380208] text-white text-xs font-semibold uppercase tracking-wider rounded-lg transition-transform hover:-translate-y-0.5 shadow-md shadow-[#380208]/20"
            >
              My wardrobe
            </button>
          ) : (
            <button
              onClick={() => router.push('/login')}
              className="px-5 py-2 bg-[#380208] text-white text-xs font-semibold uppercase tracking-wider rounded-lg transition-transform hover:-translate-y-0.5 shadow-md shadow-[#380208]/20"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 md:px-12 py-12 flex flex-col gap-20">
        <DemoBanner className="-mb-10" />
        {/* Hero Section */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-12 items-center min-h-[460px]">
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase text-[#867272]">
              <span className="w-6 h-px bg-[#d9c1c0]" />
              Your wardrobe, curated
            </div>
            <h1 className="serif text-5xl md:text-7xl font-bold leading-[1.08] text-[#1e1b18] tracking-tight">
              Know before<br /><em className="font-normal">you buy.</em>
            </h1>
            <p className="text-base md:text-lg leading-relaxed text-[#544342] max-w-lg">
              Charis builds outfits from clothes you have, shows them on you,
              and tells you when that new jacket isn&apos;t worth buying.
            </p>
            {session ? (
              <div className="flex gap-4 pt-2 flex-wrap">
                <button
                  className="px-8 py-4 bg-[#380208] text-white rounded-lg font-semibold text-sm transition-all hover:-translate-y-0.5 shadow-lg shadow-[#380208]/25"
                  onClick={() => router.push('/fitting-room')}
                >
                  Try an outfit on
                </button>
                <button
                  className="px-8 py-4 border border-[#867272]/40 text-[#1e1b18] rounded-lg font-medium text-sm transition-all hover:border-[#380208] hover:-translate-y-0.5 bg-transparent"
                  onClick={() => router.push('/styling')}
                >
                  Plan today&apos;s look
                </button>
              </div>
            ) : (
              <div className="flex gap-4 pt-2 flex-wrap items-start">
                <DemoButton
                  className="px-8 py-4 bg-[#380208] text-white rounded-lg font-semibold text-sm shadow-lg shadow-[#380208]/25"
                  note="A full wardrobe, no sign-up."
                />
                <button
                  className="px-8 py-4 border border-[#867272]/40 text-[#1e1b18] rounded-lg font-medium text-sm transition-colors hover:border-[#380208]"
                  onClick={() => router.push('/login')}
                >
                  Use my own clothes
                </button>
              </div>
            )}
          </div>

          <div className="relative">
            <div className="rounded-2xl overflow-hidden aspect-[4/3] shadow-2xl shadow-[#590713]/15">
              <img
                src="/clothes-rail.webp"
                alt="A rail of clothes"
                className="w-full h-full object-cover object-center"
              />
            </div>

            {/* AI Today's Suggestion Card — Weather Geolocation Powered */}
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="absolute -bottom-6 right-4 md:right-8 bg-white/95 backdrop-blur-xl border border-[#d9c1c0]/60 rounded-xl p-5 shadow-2xl min-w-[240px] max-w-[280px] flex flex-col gap-2.5"
            >
              <div className="flex justify-between items-center">
                <span className="eyebrow flex items-center gap-1.5 text-[#380208]">
                  <HugeiconsIcon icon={SparklesIcon} size={12} className="text-[#380208]" /> Today's Suggestion
                </span>
                <button
                  onClick={() => suggestToday(items)}
                  disabled={loadingSuggestion}
                  title="Suggest something else"
                  className="text-[#867272] hover:text-[#380208] transition-colors p-1"
                >
                  <HugeiconsIcon icon={RefreshIcon} size={12} className={loadingSuggestion ? 'animate-spin' : ''} />
                </button>
              </div>
              <p className="serif text-xl font-semibold text-[#1e1b18] leading-snug">
                {suggestion?.title ?? (loadingSuggestion ? 'Checking the weather...' : 'No suggestion right now')}
              </p>
              {suggestion?.detail && <p className="text-xs text-[#544342] leading-normal">{suggestion.detail}</p>}
              {weather && (
                <div className="flex items-center gap-2 text-xs font-medium text-[#380208] bg-[#fbf2ed] px-2.5 py-1.5 rounded-md w-fit mt-1">
                  <HugeiconsIcon icon={ThermometerIcon} size={14} />
                  <span>{weather}</span>
                </div>
              )}
            </motion.div>
          </div>
        </section>

        {!session && !isLoading && <LandingSections />}

        {/* Only for people with a wardrobe to show */}
        {session && (
        <section className="flex flex-col gap-8">
          <div className="flex justify-between items-end border-b border-[#d9c1c0]/40 pb-4">
            <div>
              <span className="eyebrow text-[#867272]">Your wardrobe</span>
              <h2 className="serif text-3xl md:text-4xl font-semibold text-[#1e1b18] mt-1">Recent Additions</h2>
            </div>
            <button
              className="flex items-center gap-2 text-sm font-semibold text-[#380208] hover:gap-3 transition-all"
              onClick={() => router.push('/wardrobe')}
            >
              View Full Collection <HugeiconsIcon icon={ArrowRight01Icon} size={16} />
            </button>
          </div>

          {loadingItems ? (
            <div className="py-12 flex justify-center items-center">
              <div className="w-8 h-8 border-2 border-[#380208]/30 border-t-[#380208] rounded-full animate-spin" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 bg-white/60 border border-dashed border-[#d9c1c0] rounded-2xl flex flex-col items-center justify-center text-center p-8">
              <p className="serif text-xl font-semibold text-[#1e1b18]">No garments added to your library yet</p>
              <p className="text-xs text-[#544342] mt-1 mb-4">Add a few pieces to see them here.</p>
              <button
                onClick={() => router.push('/wardrobe')}
                className="px-5 py-2.5 bg-[#380208] text-white rounded-lg text-xs font-semibold uppercase tracking-wider hover:bg-[#54161b] flex items-center gap-1.5 shadow-md"
              >
                <HugeiconsIcon icon={PlusSignIcon} size={14} /> Add Garment
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {items.slice(0, 3).map((item, i) => (
                <motion.div
                  key={item.id}
                  className="cursor-pointer flex flex-col gap-3 group"
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 * i }}
                  onClick={() => router.push('/wardrobe')}
                >
                  <div className="relative rounded-xl overflow-hidden aspect-[3/4] bg-[#f5ece7] shadow-md transition-all duration-300 group-hover:-translate-y-1.5 group-hover:shadow-xl">
                    <GarmentImage
                      src={item.image_url}
                      width={400}
                      alt={item.name}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <span className="absolute top-4 right-4 bg-white/90 backdrop-blur-md px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase text-[#1e1b18]">
                      {item.category}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 pt-1">
                    <h3 className="serif text-xl font-semibold text-[#1e1b18] group-hover:text-[#380208] transition-colors">
                      {item.name}
                    </h3>
                    <p className="text-xs text-[#544342]">
                      {[item.brand, item.seasons[0]?.name].filter(Boolean).join(' • ')}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </section>
        )}
      </main>

      {/* Editorial Footer */}
      <footer className="w-full border-t border-[#d9c1c0]/50 bg-[#fbf2ed] px-8 py-8 mt-12">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-4 text-xs text-[#867272]">
          <div className="flex items-center gap-2">
            <span className="serif font-bold text-sm text-[#380208]">CHARIS</span>
            <span>— The Wardrobe Operating System</span>
          </div>
          <p>© 2026 Charis · <a href="/privacy" className="hover:text-[#380208]">Privacy</a></p>
        </div>
      </footer>
    </div>
  );
}
