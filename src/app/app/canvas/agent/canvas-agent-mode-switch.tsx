import { Bot, Check, ListChecks, MessageCircleQuestion } from 'lucide-react';
import type { CanvasAgentComposerMode } from './canvas-agent-composer';
import type { CanvasAgentCopy } from './canvas-agent-copy';

// Scope the accent to the composer so the selected mode and send action stay in sync.
export const modeAccent = { ask: '#83ceff', plan: '#c7afff', agent: '#c6f24b' };
const icons = { ask: MessageCircleQuestion, plan: ListChecks, agent: Bot };

export function CanvasAgentModeSwitch({ mode, onMode, copy, isZh, disabled }: {
  mode: CanvasAgentComposerMode;
  onMode: (mode: CanvasAgentComposerMode) => void;
  copy: CanvasAgentCopy;
  isZh: boolean;
  disabled: boolean;
}) {
  return (
    <div role="group" aria-label={isZh ? '助手模式' : 'Assistant mode'} className="flex w-fit max-w-full gap-0.5 rounded-lg bg-[#090d14] p-0.5">
      {(['ask', 'plan', 'agent'] as const).map(item => {
        const active = mode === item;
        const Icon = active ? Check : icons[item];
        return (
          <button key={item} type="button" aria-pressed={active} aria-label={`${item[0].toUpperCase() + item.slice(1)} · ${copy.modes[item]}`}
            title={copy.modes[item]} disabled={disabled} onClick={() => onMode(item)}
            style={{ color: active ? '#10151d' : modeAccent[item], backgroundColor: active ? modeAccent[item] : undefined }}
            className="flex min-h-6 cursor-pointer items-center justify-center gap-1 rounded-md px-2 text-[11px] font-semibold hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-50 motion-safe:transition-colors">
            <Icon aria-hidden="true" className="size-3" strokeWidth={active ? 3 : 2} />
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        );
      })}
    </div>
  );
}
