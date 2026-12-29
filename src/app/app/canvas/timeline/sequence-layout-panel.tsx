'use client';

import { loadTrackWaveform } from './sequence-track-media-cache';
import { speakerCuts } from '@/service/canvas/core/sequence/layout';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  layouts,
  regionSchema,
  backgroundSchema,
  type Region,
  type CanvasSequence,
} from '@/model/canvas-sequence';
import { arrange, rect, setRegion } from '@/service/canvas/core/sequence/layout';
import type { SequenceSelection } from './sequence-timeline-model';
import type { SequenceSource } from './use-sequence-sources';
import { NumField, SelectField } from './sequence-fields';

const template = z.object({
  regions: z.array(regionSchema).min(1).max(13),
  background: backgroundSchema.optional(),
});
const storageKey = 'scro.layout.v1';
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v * 100) / 100));
const button =
  'cursor-pointer rounded-lg border border-white/15 bg-white/5 px-2 py-2 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-lime-300';
type Props = {
  seq: CanvasSequence;
  selection: SequenceSelection;
  onSelect: (value: SequenceSelection) => void;
  sources: Record<string, SequenceSource>;
  isZh: boolean;
  onChange: (seq: CanvasSequence) => void;
};

export function SequenceLayoutPanel({ seq, selection, onSelect, sources, isZh, onChange }: Props) {
  const t = (cn: string, en: string) => (isZh ? cn : en);
  const { video, overlay, captions } = seq.tracks;
  const videos = overlay.filter((l) => l.kind === 'video');
  const items = [...video, ...overlay.filter((l) => l.kind !== 'text')];
  const item = items.find((i) => i.id === selection?.id) ?? items[0];
  const r = item?.region ?? rect();
  const bg = seq.background ?? { color: '#000000' };
  const labels = [
    t('自動', 'Auto'),
    t('解說', 'Reaction'),
    t('上下', 'Split'),
    t('畫中畫', 'PiP'),
    t('並排', 'Side by side'),
    t('網格', 'Grid'),
  ];
  const apply = (next?: CanvasSequence) => {
    if (!next)
      return toast.error(
        t('請連接足夠的影片、移除轉場並預留圖層。', 'Check clip count, transitions and available layers.'),
      );
    onChange(next);
  };
  const custom = (save: boolean) => {
    try {
      if (save) {
        const regions = [video[0], ...videos].map((v) => v?.region && { ...v.region, tracking: undefined });
        localStorage.setItem(storageKey, JSON.stringify(template.parse({ regions, background: seq.background })));
        toast.success(t('版面已儲存於此瀏覽器', 'Layout saved in this browser'));
      } else {
        const data = template.parse(JSON.parse(localStorage.getItem(storageKey) ?? 'null'));
        apply(arrange({ ...seq, background: data.background }, data.regions));
      }
    } catch {
      toast.error(
        t(
          '請先設定每個影片區域並確認瀏覽器可儲存版面。',
          'Set all video regions and enable browser storage first.',
        ),
      );
    }
  };
  const [busy, setBusy] = useState(false);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), [seq]);
  const automate = async (mode: 'speaker' | 'track' | 'cutout') => {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    const timer = setTimeout(() => controller.abort(), 180000);
    setBusy(true);
    try {
      if (mode === 'speaker') {
        const base = arrange(seq, 'pip');
        if (
          !base ||
          base.tracks.video.length !== 1 ||
          base.tracks.overlay.filter((l) => l.kind === 'video').length !== 1
        )
          throw Error(t('請使用兩段獨立收音的影片', 'Use two separately recorded microphones'));
        const a = base.tracks.video[0],
          b = base.tracks.overlay.find((l) => l.kind === 'video')!;
        if (b.startSec || a.inSec || b.inSec || a.speed !== 1 || (b.speed ?? 1) !== 1 || a.muted)
          throw Error(
            t('請使用同步、未剪輯的原速影片', 'Use synced, untrimmed videos with audio at normal speed'),
          );
        const levels = async (ref: string) => {
          const source = sources[ref];
          const wave = source?.url && (await loadTrackWaveform(source.url, source.durationSec));
          if (!wave) throw Error(t('無法讀取音軌（每段上限 24 MB）', 'Cannot read audio (24 MB per source)'));
          return Array.from({ length: Math.floor(wave.durationSec * 2) }, (_, i) => {
            const samples = wave.peaks.subarray(50 * i, 50 * i + 50);
            return Math.sqrt(samples.reduce((s, v) => s + v * v, 0) / samples.length);
          });
        };
        const cuts = speakerCuts(await levels(a.ref), await levels(b.ref!));
        if (!cuts.length || cuts.length > 120)
          throw Error(t('未能辨識清晰的輪流發言', 'No clear turn-taking detected'));
        controller.signal.throwIfAborted();
        const next = setRegion(setRegion(base, a.id, rect()), b.id, rect());
        onChange({ ...next, primaryAudio: undefined, speaker: { id: b.id, cuts } });
      } else {
        const source = sources[item.ref!];
        if (!source?.url) throw Error(t('請連接影片', 'Connect a video'));
        const { analysePerson } = await import('./sequence-vision');
        const offset = 'kind' in item ? item.startSec : 0;
        const tracking = await analysePerson(
          source.url,
          controller.signal,
          mode === 'track'
            ? {
                start: item.inSec ?? 0,
                end: 'kind' in item ? undefined : item.outSec,
                speed: item.speed ?? 1,
                offset,
              }
            : undefined,
        );
        controller.signal.throwIfAborted();
        if (tracking) patch({ fit: 'cover', tracking });
        else
          toast.success(
            t(
              '請將下載的透明影片拖回畫布並連接為圖層',
              'Drop the downloaded WebM on the canvas and connect it as a layer',
            ),
          );
      }
    } catch (error) {
      if (!controller.signal.aborted)
        toast.error(error instanceof Error ? error.message : t('分析失敗', 'Analysis failed'));
    } finally {
      clearTimeout(timer);
      task.current = null;
      setBusy(false);
    }
  };
  const patch = (change: Partial<Region>) => onChange(setRegion(seq, item.id, { ...r, ...change }));
  return (
    <div className="space-y-3 text-xs text-white/85">
      {busy && (
        <button type="button" className={button} onClick={() => task.current?.abort()}>
          {t('分析中 · 取消', 'Analysing · Cancel')}
        </button>
      )}
      <fieldset disabled={busy} className="space-y-3">
        <p>
          {t(
            '套用後影片同步播放，以主軌長度為準。暫停可拖曳。',
            'Presets play clips together for the main track duration. Pause to drag.',
          )}
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {layouts.map((key, i) => (
            <button key={key} type="button" className={button} onClick={() => apply(arrange(seq, key))}>
              {labels[i]}
            </button>
          ))}
        </div>
        {item && (
          <>
            <SelectField
              label={t('區域', 'Region')}
              value={item.id}
              options={items.map((i, n) => ({
                value: i.id,
                label: `${n + 1} · ${sources[i.ref ?? '']?.label ?? i.id}`,
              }))}
              onChange={(id) => onSelect({ id, kind: video.some((c) => c.id === id) ? 'clip' : 'layer' })}
            />
            <div className="grid grid-cols-2 gap-2">
              {(['x', 'y', 'w', 'h', 'fx', 'fy'] as const).map((k, i) => {
                const max = [100 - r.w, 100 - r.h, 100 - r.x, 100 - r.y, 100, 100][i];
                const min = i === 2 || i === 3 ? 2 : 0;
                return (
                  <NumField
                    key={k}
                    label={
                      [
                        'X %',
                        'Y %',
                        t('寬 %', 'Width %'),
                        t('高 %', 'Height %'),
                        t('焦點 X', 'Focus X'),
                        t('焦點 Y', 'Focus Y'),
                      ][i]
                    }
                    value={Number(r[k].toFixed(2))}
                    min={min}
                    max={max}
                    onChange={(v) =>
                      patch({ [k]: clamp(v ?? min, min, max), ...(i >= 4 ? { tracking: undefined } : {}) })
                    }
                  />
                );
              })}
            </div>
            <SelectField
              label={t('填充', 'Fit')}
              value={r.fit}
              options={[
                { value: 'cover', label: t('裁切填滿', 'Cover') },
                { value: 'contain', label: t('完整顯示', 'Contain') },
              ]}
              onChange={(fit) => patch({ fit: fit as Region['fit'] })}
            />
            <button type="button" className={button} onClick={() => onChange(setRegion(seq, item.id, undefined))}>
              {t('恢復原始定位', 'Restore original placement')}
            </button>
          </>
        )}
        {item && sources[item.ref!]?.kind === 'video' && (
          <>
            <p>
              {t(
                '本機分析 · 首次下載 MediaPipe 模型。去背輸出無聲 WebM，最長兩分鐘。',
                'On device · Downloads MediaPipe on first use. Cutout: silent WebM, up to 2 min.',
              )}
            </p>
            <button type="button" className={button} onClick={() => void automate('track')}>
              {t('追蹤人物裁切', 'Track person')}
            </button>
            <button type="button" className={button} onClick={() => void automate('cutout')}>
              {t('去背並下載', 'Download cutout')}
            </button>
          </>
        )}
        <button type="button" className={button} onClick={() => void automate('speaker')}>
          {t('依雙麥音量切鏡', 'Switch by mic levels')}
        </button>
        <SelectField
          label={t('影片音源', 'Video audio')}
          value={seq.primaryAudio ?? ''}
          options={[
            { value: '', label: t('主軌', 'Main track') },
            ...videos.map((l) => ({ value: l.id, label: sources[l.ref!]?.label ?? l.id })),
          ]}
          onChange={(primaryAudio) =>
            onChange({ ...seq, speaker: undefined, primaryAudio: primaryAudio || undefined })
          }
        />
        <SelectField
          label={t('背景', 'Background')}
          value={bg.blur ? 'blur' : bg.gradient ? 'gradient' : 'solid'}
          options={[
            { value: 'solid', label: t('純色', 'Solid') },
            { value: 'gradient', label: t('漸層', 'Gradient') },
            { value: 'blur', label: t('模糊主影片', 'Blur main video') },
          ]}
          onChange={(mode) =>
            onChange({
              ...seq,
              background: {
                color: bg.color,
                blur: mode === 'blur',
                gradient: mode === 'gradient' ? '#651535' : undefined,
              },
            })
          }
        />
        {!bg.blur &&
          (['color', 'gradient'] as const).map(
            (k) =>
              bg[k] && (
                <input
                  key={k}
                  aria-label={k}
                  type="color"
                  value={bg[k]}
                  onChange={(e) => onChange({ ...seq, background: { ...bg, [k]: e.target.value } })}
                />
              ),
          )}
        <div className="grid grid-cols-2 gap-2">
          {(['x', 'y'] as const).map((k) => (
            <NumField
              key={k}
              label={`${t('字幕', 'Captions')} ${k.toUpperCase()} %`}
              min={0}
              max={100}
              value={captions?.anchor?.[k] ?? (k === 'x' ? 50 : 90)}
              onChange={(v) =>
                onChange({
                  ...seq,
                  tracks: {
                    ...seq.tracks,
                    captions: {
                      look: 'clean',
                      position: 'bottom',
                      ...captions,
                      anchor: { x: 50, y: 90, ...captions?.anchor, [k]: clamp(v ?? 0, 0, 100) },
                    },
                  },
                })
              }
            />
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" className={button} onClick={() => custom(true)}>
            {t('儲存版面', 'Save layout')}
          </button>
          <button type="button" className={button} onClick={() => custom(false)}>
            {t('套用儲存版面', 'Load layout')}
          </button>
        </div>
      </fieldset>
    </div>
  );
}

export function RegionDrag({
  seq,
  selection,
  onSelect,
  onChange,
  time,
  clipId,
}: Pick<Props, 'seq' | 'selection' | 'onSelect'> & {
  time: number;
  clipId?: string;
  onChange: (id: string, r: Region) => void;
}) {
  const [drag, setDrag] = useState<{
    id: string;
    start: Region;
    r: Region;
    x: number;
    y: number;
    resize: boolean;
  }>();
  const layers = seq.tracks.overlay.filter(
    (l) => l.kind !== 'text' && time >= l.startSec && time < (l.endSec ?? Infinity),
  );
  return (
    <>
      {[...seq.tracks.video.filter((c) => c.id === clipId), ...layers].map((item) => {
        const r = drag?.id === item.id ? drag.r : item.region;
        if (!r) return null;
        return (
          <div
            key={item.id}
            className={`absolute z-10 touch-none cursor-move border ${selection?.id === item.id ? 'border-lime-300' : 'border-white/50'}`}
            style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              onSelect({ kind: 'kind' in item ? 'layer' : 'clip', id: item.id });
              setDrag({
                id: item.id,
                start: r,
                r,
                x: e.clientX,
                y: e.clientY,
                resize: e.target !== e.currentTarget,
              });
            }}
            onPointerMove={(e) => {
              if (!drag || drag.id !== item.id) return;
              const bounds = e.currentTarget.parentElement!.getBoundingClientRect();
              const dx = ((e.clientX - drag.x) * 100) / bounds.width,
                dy = ((e.clientY - drag.y) * 100) / bounds.height;
              const s = drag.start;
              setDrag({
                ...drag,
                r: drag.resize
                  ? { ...s, w: clamp(s.w + dx, 2, 100 - s.x), h: clamp(s.h + dy, 2, 100 - s.y) }
                  : { ...s, x: clamp(s.x + dx, 0, 100 - s.w), y: clamp(s.y + dy, 0, 100 - s.h) },
              });
            }}
            onPointerCancel={() => setDrag(undefined)}
            onPointerUp={() => {
              if (drag && drag.r !== drag.start) onChange(drag.id, drag.r);
              setDrag(undefined);
            }}
          >
            <span className="absolute bottom-0 right-0 size-6 cursor-nwse-resize border-b-4 border-r-4 border-lime-300" />
          </div>
        );
      })}
    </>
  );
}
