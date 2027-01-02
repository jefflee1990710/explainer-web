'use client';

import { RefreshCw } from 'lucide-react';
import { price, secondary, type PixelView } from './pixel-view';

// Regenerates one finished child together with the children that depend on it.
export function PixelRerunButton({ view, target, label }: { view: PixelView; target: string; label: string }) {
  const quote = view.rerunQuote(target);
  if (!quote) return null;
  const more = quote.ids.length - 1;
  return <button type="button" disabled={view.locked} className={secondary} onClick={() => view.run(target)}
    title={more > 0 ? (view.isZh ? `連同 ${more} 個相依步驟` : `Includes ${more} dependent step(s)`) : undefined}>
    <RefreshCw className="size-3" />{label}{more > 0 ? ` +${more}` : ''}{quote.usd > 0 ? ` · ${price(quote.usd)}` : ''}
  </button>;
}
