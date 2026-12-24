import Link from 'next/link';
import { GarmentImage } from '@/components/ui/GarmentImage';
import { DEMO_CHECK, DEMO_SHOP_ITEM } from '@/lib/demo';
import { DemoButton } from './DemoButton';

const STEPS = [
  ['Add your clothes', 'Take a photo of each piece. Charis works out what it is and what colour it is.'],
  ['Check before you buy', 'Add the thing you want. See if you already own something like it, and how often you would wear it.'],
  ['See it on you', 'Put on a whole outfit, up to four pieces, mixing the new thing with your own clothes.'],
];

const MORE = [
  ['Outfits from what you own', 'Ranked, with a plain reason for each one.'],
  ['Packing for trips', 'Say what you are doing each day and get a list that covers it.'],
  ['What you really wear', 'Cost per wear, forgotten pieces, and a total of the money you did not spend.'],
];

/** What Charis does, for people who haven't signed in. */
export function LandingSections() {
  return (
    <>
      <section className="grid grid-cols-1 md:grid-cols-2 gap-10 md:gap-16 items-center">
        <div className="flex flex-col gap-4">
          <h2 className="serif text-3xl md:text-5xl font-bold text-[#1e1b18] leading-tight">Should you buy it?</h2>
          <p className="text-base text-[#544342] leading-relaxed max-w-md">
            Most try-on apps want you to say yes. Charis looks at what is already in your wardrobe first,
            and it will tell you to leave something in the shop.
          </p>
        </div>

        <figure className="bg-white rounded-2xl border border-[#d9c1c0] p-5 md:p-7 shadow-xl shadow-[#590713]/10 flex flex-col gap-5">
          <div className="flex gap-4 items-center">
            <GarmentImage src={DEMO_SHOP_ITEM.image_url} alt={DEMO_SHOP_ITEM.name} width={80} className="w-20 h-24 rounded-lg object-cover shrink-0" />
            <div>
              <p className="text-sm text-[#544342]">{DEMO_SHOP_ITEM.name}, ${DEMO_SHOP_ITEM.price}</p>
              <p className="serif text-3xl font-bold text-red-800">Leave it</p>
            </div>
          </div>
          <ul className="flex flex-col gap-2 text-sm text-[#1e1b18]">
            {DEMO_CHECK.reasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
          <div className="flex gap-3 items-start">
            {DEMO_CHECK.owned.map((piece) => (
              <div key={piece.name} className="flex flex-col gap-1.5 w-24">
                <GarmentImage src={piece.image_url} alt="" width={96} className="w-24 h-28 rounded-lg object-cover" />
                <span className="text-xs text-[#544342]">{piece.name}</span>
              </div>
            ))}
          </div>
          <figcaption className="text-xs text-[#867272] border-t border-[#d9c1c0]/50 pt-3">
            A real answer from the demo wardrobe.
          </figcaption>
        </figure>
      </section>

      <section className="flex flex-col gap-8">
        <h2 className="serif text-3xl md:text-4xl font-semibold text-[#1e1b18]">How it works</h2>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {STEPS.map(([title, detail], i) => (
            <li key={title} className="border-t-2 border-[#380208] pt-4 flex flex-col gap-2">
              <h3 className="serif text-xl font-bold text-[#1e1b18]">{i + 1}. {title}</h3>
              <p className="text-sm text-[#544342] leading-relaxed">{detail}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-[1fr_2fr] gap-8">
        <h2 className="serif text-3xl md:text-4xl font-semibold text-[#1e1b18]">Then it keeps being useful</h2>
        <dl className="divide-y divide-[#d9c1c0]/60">
          {MORE.map(([title, detail]) => (
            <div key={title} className="py-4 first:pt-0 grid sm:grid-cols-2 gap-1 sm:gap-6">
              <dt className="font-semibold text-[#1e1b18]">{title}</dt>
              <dd className="text-sm text-[#544342] leading-relaxed">{detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="rounded-2xl bg-[#380208] text-white p-8 md:p-14 flex flex-col md:flex-row md:items-center justify-between gap-8">
        <div className="flex flex-col gap-3 max-w-xl">
          <h2 className="serif text-3xl md:text-4xl font-bold">Have a look around first</h2>
          <p className="text-sm text-white/85 leading-relaxed">
            The demo is already full of sample clothes, outfits and a packed trip. Try-ons are made by Clothsy AI,
            only after you agree, and Charis doesn&apos;t keep your photo.{' '}
            <Link href="/privacy" className="underline underline-offset-2">How photos are handled</Link>
          </p>
        </div>
        <DemoButton
          className="px-8 py-4 bg-white text-[#380208] rounded-lg font-semibold text-sm whitespace-nowrap"
          note="No sign-up. Wiped after a day."
          noteClassName="text-white/80 max-w-[16rem]"
        />
      </section>
    </>
  );
}
