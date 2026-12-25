'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { reframeEditorVersion, type CameraV1 } from '@/service/canvas/core/depth-reframe';
import type { resolveNodeInputs } from '@/service/canvas/core/graph';
import { CANVAS_MAX_UPLOAD_BYTES } from '@/service/canvas/core/media-upload-rules';
import { isGenerationInputPatch } from '@/service/canvas/core/stale-outputs';
import type { CanvasNodeActionsContextValue } from './port-colors';
import type { ModelNodeCardView } from './model-node-card-view';
import { submitReframe } from './reframe-submit';

type Snapshot = { camera: CameraV1; png: Blob; originalVersion: string; depthVersion: string; current: () => boolean };

export function useReframeRun({ view, workspace, inputs, sources, saved, key, expected, blocked, stale, close }: {
  view: ModelNodeCardView;
  workspace: CanvasNodeActionsContextValue['reframe'];
  inputs: ReturnType<typeof resolveNodeInputs>['inputs'];
  sources: { originalImage?: string; depthMap?: string; derivedFrom?: string };
  saved?: CameraV1;
  key: string;
  expected: number;
  blocked: boolean;
  stale: boolean;
  close: () => void;
}) {
  const { id, data, toolParams, isZh } = view;
  const lock = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState<{ previous?: string }>();
  const [error, setError] = useState<string>();
  const awaitingRefresh = !!submitted && submitted.previous === data?.lastJobId;
  const unavailable = blocked || awaitingRefresh;
  // Cancel work on unmount or a change to any input, permission or displayed price.
  useLayoutEffect(() => {
    const active = new AbortController();
    controller.current = active;
    return () => active.abort();
  }, [key, unavailable, expected, workspace?.canvasId]);

  async function run(editor?: Snapshot) {
    const signal = controller.current?.signal;
    const { originalImage, depthMap } = sources;
    if (lock.current || unavailable || !workspace || !originalImage || !depthMap || !signal || signal.aborted || (!editor && stale)) return;
    lock.current = true;
    setPending(true);
    setError(undefined);
    const current = () => !signal.aborted && (!editor || editor.current());
    try {
      const { camera, png, originalVersion, depthVersion } = editor ?? await (await import('./reframe-source'))
        .cardSnapshot({ ...sources, originalImage, depthMap }, saved, signal);
      if (!current()) return;
      if (png.size > CANVAS_MAX_UPLOAD_BYTES) {
        setError(isZh ? '取景 PNG 過大，請使用較小的原圖和深度圖。' : 'Snapshot too large. Use a smaller original and depth map.');
        return;
      }
      const { uploadCanvasMediaFile } = await import('../workspace/upload-canvas-media');
      const { quoteReframe, confirmReframe } = await import('@/presentation/actions/canvas');
      if (!current()) return;
      await workspace.save();
      if (!current()) return;
      const upload = await uploadCanvasMediaFile(new File([png], 'reframe.png', { type: 'image/png' }));
      if (!upload.ok) throw Error(upload.error);
      const editorVersion = await reframeEditorVersion(data, inputs);
      const result = await submitReframe({ expected, current, refresh: workspace.refresh,
        quote: () => quoteReframe({ canvasId: workspace.canvasId, nodeId: id, camera, snapshotUrl: upload.url,
          editorVersion, originalVersion, depthVersion }),
        confirm: async quoteId => {
          await confirmReframe(quoteId);
          setSubmitted({ previous: data.lastJobId });
          if (current() && isGenerationInputPatch(data, { toolParams: { ...toolParams, camera, cameraSources: sources } })) {
            workspace.markStale([id]);
          }
        },
      });
      if (result === 'price') setError(isZh ? '報價已變更，未扣款。請重新整理後再試。' : 'The rate changed. No credits were used. Reload and try again.');
      if (result === 'ok') close();
    } catch {
      if (current()) setError(isZh ? '無法確認提交結果。請檢查圖片、深度圖、WebGL、餘額及任務狀態後再試。' : 'Could not verify submission. Check images, depth map, WebGL, balance and job status before retrying.');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { run, busy: pending || awaitingRefresh, error, clearError: () => setError(undefined) };
}
