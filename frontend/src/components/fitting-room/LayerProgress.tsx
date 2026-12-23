import type { LookLayer } from '@/api/tryon.api';

function describe(layer: LookLayer): string {
  switch (layer.status) {
    case 'waiting':
      return 'Up next';
    case 'pending':
      return 'Putting it on...';
    case 'skipped':
      return layer.note || 'Skipped';
    case 'success':
      return layer.from_cache ? 'Reused, no wait' : layer.seconds !== null ? `${layer.seconds}s` : 'Done';
  }
}

const DOT = {
  waiting: 'bg-[#e1d8d4]',
  pending: 'bg-amber-500 animate-pulse',
  success: 'bg-emerald-600',
  skipped: 'bg-red-500',
};

export function LayerProgress({ layers }: { layers: LookLayer[] }) {
  return (
    <ol className="flex flex-col gap-2" aria-live="polite">
      {layers.map((layer) => (
        <li key={layer.position} className="flex items-baseline gap-3 text-sm">
          <span className={`w-2 h-2 rounded-full shrink-0 -translate-y-px ${DOT[layer.status]}`} />
          <span className="font-semibold text-[#1e1b18] truncate">{layer.title}</span>
          <span className="ml-auto text-xs text-[#544342] text-right">{describe(layer)}</span>
        </li>
      ))}
    </ol>
  );
}
