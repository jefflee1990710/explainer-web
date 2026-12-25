import { button } from '../nodes/reframe-controls';
import { editFrame, type Layer, type Frame } from './motion-draft';
import { MotionNumber } from './motion-number';

const labels = {
  x: ['X', 'X'], y: ['Y', 'Y'], rotation: ['Rotation °', '旋轉 °'], scale: ['Scale', '縮放'],
  opacity: ['Opacity', '不透明度'], progress: ['Progress', '進度'],
};
const curves = ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'bounce'] as const;

export function MotionTimeline({ layer, time, end, seek, playing, play, update, isZh }: {
  layer: Layer; end: number; time: number; seek: (time: number) => void; playing: boolean; play: () => void;
  update: (layer: Layer) => void; isZh: boolean;
}) {
  const frame = layer.keyframes?.find(key => key.time === time);
  const defaults = { x: layer.x, y: layer.y, rotation: layer.rotation ?? 0, scale: 1, opacity: layer.opacity ?? 1, progress: 1 };
  function patch(values: Partial<Frame> | null) {
    update(editFrame(layer, time, values));
  }
  return <div className="grid gap-3">
    <div className="flex items-center gap-3">
      <button type="button" className={button} onClick={play}>
        {playing ? (isZh ? '暫停' : 'Pause') : (isZh ? '播放' : 'Play')}
      </button>
      <div className="relative min-w-0 flex-1">
        <input type="range" aria-label={isZh ? '時間軸' : 'Timeline'} min={0} max={end} step={0.01} value={time}
          className="block w-full accent-[#c6f24b]" onChange={event => seek(event.currentTarget.valueAsNumber)} />
        <div className="relative mx-2 h-4">
          {layer.keyframes?.map(key => <button key={key.time} type="button" style={{ left: `${key.time / end * 100}%` }}
            aria-label={`${isZh ? '關鍵影格' : 'Keyframe'} ${key.time}s`} aria-pressed={frame === key}
            className="absolute top-0 size-4 -translate-x-1/2 text-white/70 aria-pressed:text-[#c6f24b]" onClick={() => seek(key.time)}>◆</button>)}
        </div>
      </div>
      <output className="w-12 text-right tabular-nums">{time.toFixed(2)}s</output>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <strong className="min-w-0 truncate">{layer.id}</strong>
      <button type="button" className={button} disabled={playing} onClick={() => patch(frame ? null : {})}>
        {frame ? (isZh ? '移除關鍵影格' : 'Remove keyframe') : (isZh ? '新增關鍵影格' : 'Add keyframe')}
      </button>
      {frame && !playing && <select aria-label={isZh ? '緩動' : 'Easing'} className="rounded-md border border-white/10 bg-[#0b0e14] p-1.5"
        value={frame.easing ?? 'linear'} onChange={event => patch({ easing: event.target.value as Frame['easing'] })}>
        {curves.map(curve => <option key={curve}>{curve}</option>)}
      </select>}
    </div>
    {frame && !playing && <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {(Object.keys(labels) as (keyof typeof labels)[]).map(key => {
        if (key === 'progress' && !['line', 'path', 'polygon'].includes(layer.type)) return null;
        const unit = key === 'opacity' || key === 'progress';
        return <MotionNumber key={key} label={labels[key][Number(isZh)]} value={frame[key] ?? defaults[key]}
          step={unit || key === 'scale' ? 0.05 : 1} min={unit ? 0 : undefined} max={unit ? 1 : undefined}
          onChange={value => patch({ [key]: value })} />;
      })}
    </div>}
  </div>;
}
