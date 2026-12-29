'use client';

import React from 'react';
import { toast } from 'sonner';

type Options = {
  isZh: boolean;
  cost: string;
  balance: string;
  model?: HTMLElement | null;
  duration?: HTMLInputElement | null;
};

// Keep the canvas mounted while checking trial eligibility or buying credits.
export function CreditOptions({ isZh, model, duration }: Options) {
  return <span className="flex flex-wrap gap-3 font-medium underline">
    {model && <button type="button" onClick={() => { model.focus(); model.click(); }}>
      {isZh ? '改用較便宜模型' : 'Compare cheaper models'}
    </button>}
    {duration && Number(duration.value) > Number(duration.min) && <button type="button" onClick={() => duration.focus()}>
      {isZh ? '縮短影片時長' : 'Shorten duration'}
    </button>}
    <a target="_blank" rel="noopener noreferrer" href="/app/usage">{isZh ? '加值' : 'Add credits'}</a>
    <a target="_blank" rel="noopener noreferrer" href="/free-trial">{isZh ? '查看試用額度與範本' : 'Check trial credit and templates'}</a>
  </span>;
}

export function showCreditOptions(options: Options) {
  const { isZh, cost, balance } = options;
  toast.error(isZh ? `餘額不足：本次需要 ${cost}，餘額 ${balance}` : `Insufficient credits: ${cost} required, ${balance} available`, {
    duration: 15000, closeButton: true, description: <CreditOptions {...options} />,
  });
}
