import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Privacy | Charis' };

const SECTIONS: Array<[string, string[]]> = [
  [
    'Photos of you',
    [
      'The fitting room needs a photo of you. Before you can add one, we ask you to confirm that it is you, that you are 18 or over, and that you agree to it being used.',
      'Your browser shrinks the photo and removes its hidden data, such as location. It is then sent to Clothsy, the virtual try-on service that creates the pictures. Charis keeps a reference to it, not the photo itself, and that reference stops working after 24 hours.',
      'Clothsy keeps your photo, the clothing photo and the finished picture for 90 days, including when a try-on fails. Its staff can look at them to check quality, and it uses them to train its AI. Then it deletes them. Deleting a picture does not undo what the AI has already learned from it.',
      'If you do not want that, you can use everything else in Charis without adding a photo of yourself. To have your pictures deleted sooner, write to Clothsy at support@fabricvton.com.',
      'A copy for the before and after slider stays in your browser tab and is gone when you close it.',
    ],
  ],
  [
    'Pictures we create',
    [
      'Every try-on picture is made by AI and labelled that way. It shows how pieces look together, not how they will fit.',
      'Pictures disappear after 24 hours unless you save them. Deleting a saved look deletes the copy Charis stored, not the one Clothsy keeps for 90 days.',
    ],
  ],
  [
    'Your wardrobe',
    [
      'Garment photos are stored with Cloudinary. Google Gemini looks at them to tag pieces and judge outfits. If you try a piece on, its photo is also sent to Clothsy and kept in the same way as yours.',
      'Other people never see your email address. They see your username, and only the posts and looks you choose to share.',
    ],
  ],
  [
    'Weather suggestions',
    [
      'The home page uses your location to look up the weather with Open-Meteo. If you decline, it uses a rough location from your internet address, found through ipwho.is. The town and the weather are sent to Groq to word the suggestion. Charis does not store your location.',
    ],
  ],
];

export default function PrivacyPage() {
  return (
    <main className="max-w-2xl mx-auto px-6 py-16 flex flex-col gap-10">
      <Link href="/" className="serif text-2xl font-bold text-[#380208]">Charis</Link>
      <h1 className="serif text-4xl font-bold">Your photos and data</h1>
      {SECTIONS.map(([title, paragraphs]) => (
        <section key={title} className="flex flex-col gap-3">
          <h2 className="serif text-xl font-bold">{title}</h2>
          {paragraphs.map((text) => <p key={text} className="text-[15px] leading-relaxed text-[#544342]">{text}</p>)}
        </section>
      ))}
    </main>
  );
}
