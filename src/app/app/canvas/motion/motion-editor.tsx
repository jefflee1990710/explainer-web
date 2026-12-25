'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { CanvasNode } from '@/model/canvas';
import { button } from '../nodes/reframe-controls';
import { MotionDialog } from './motion-dialog';
import { validated, type Scene } from './motion-draft';

type Props = {
  node: CanvasNode;
  onChange: (params: Record<string, unknown>) => void;
  isZh: boolean;
};

export function MotionEditor({ node, onChange, isZh }: Props) {
  const [initial, setInitial] = useState<Scene | null>(null);
  const [invalid, setInvalid] = useState(false);
  const data: CanvasNode['data'] & {
    motionArtwork?: { scene: unknown; firstUrl?: string; lastUrl?: string };
  } = node.data;
  const artwork = data.motionArtwork;
  const params = node.data.toolParams;
  const raw = params?.motionLocal ? params.motionScene ?? artwork?.scene : artwork?.scene ?? params?.motionScene;
  const previews = [
    [artwork?.firstUrl, isZh ? '首幀 PNG' : 'First PNG'],
    [artwork?.lastUrl, isZh ? '尾幀 PNG' : 'Last PNG'],
  ] as const;

  return <div className="nodrag nopan nowheel flex flex-wrap items-center gap-2 text-xs">
    <button type="button" className={`${button} w-full`} disabled={raw == null}
      onClick={() => {
        const scene = validated(raw);
        setInvalid(!scene);
        if (scene) setInitial(scene);
      }}>{isZh ? '編輯動態圖形' : 'Edit motion'}</button>
    {invalid && <p role="alert" className="text-red-300">{isZh ? '無法讀取場景。' : 'Cannot read this scene.'}</p>}
    {previews.map(([url, label]) => url && /^(https?:\/\/|\/[^/])/i.test(url) &&
      <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="text-white/70 underline hover:text-white">{label}</a>)}
    {initial && createPortal(<MotionDialog initial={initial} underlay={artwork?.underlayUrl} isZh={isZh} duration={Math.min(30, node.data.durationSeconds || 5)}
      onClose={() => setInitial(null)} onSave={scene => {
        // Patch the draft only; the last generated artwork stays intact until Run.
        onChange({ motionScene: scene, motionLocal: true, motionEdit: '',
          ...(!artwork?.underlayUrl ? { motionBackground: scene.background } : {}) });
        setInitial(null);
      }} />, document.body)}
  </div>;
}
