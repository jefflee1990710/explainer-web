import { button } from '../nodes/reframe-controls';
import { addLayer, type Layer, type Scene } from './motion-draft';
import { MotionColor } from './motion-color';
import { MotionNumber } from './motion-number';

const sizes = {
  rect: ['width', 'height', 'rx', 'ry'], circle: ['r'], ellipse: ['rx', 'ry'],
  line: ['x2', 'y2'], path: [], polygon: [], text: ['fontSize'],
} as const;
const labels = {
  width: ['Width', '寬度'], height: ['Height', '高度'], r: ['Radius', '半徑'],
  rx: ['Radius X', '水平半徑'], ry: ['Radius Y', '垂直半徑'], x2: ['X2', 'X2'], y2: ['Y2', 'Y2'],
  fontSize: ['Font size', '字級'], strokeWidth: ['Stroke width', '線寬'], x: ['X', 'X'], y: ['Y', 'Y'],
  rotation: ['Rotation °', '旋轉 °'], opacity: ['Opacity', '不透明度'],
};

export function MotionInspector({ scene, index, select, change, update, isZh }: {
  scene: Scene; index: number; select: (index: number) => void; change: (scene: Scene) => void;
  update: (layer: Layer) => void; isZh: boolean;
}) {
  const layer = scene.elements[index];
  function patch(fields: Partial<Layer>) {
    update({ ...layer, ...fields });
  }
  const defaults: Partial<Record<keyof typeof labels, number>> = {
    fontSize: 32, strokeWidth: 1, opacity: 1, rx: layer?.ry, ry: layer?.rx,
  };
  const draw = layer?.keyframes?.some(key => key.progress !== undefined);
  const outline = layer?.type === 'line' || layer?.type === 'path' || draw;
  const fields = ['x', 'y', ...(layer ? sizes[layer.type] : []), 'rotation', 'opacity', 'strokeWidth'] as const;
  return <div className="grid gap-3">
    <MotionColor label={isZh ? '背景' : 'Background'} value={scene.background}
      onChange={background => change({ ...scene, background })} />
    <div className="flex flex-wrap gap-1.5">
      {(['text', 'rect', 'circle'] as const).map((type, i) => <button type="button" key={type} className={button}
        onClick={() => {
          change({ ...scene, elements: [...scene.elements, addLayer(scene, type, isZh)] });
          select(scene.elements.length);
        }}>+ {isZh ? ['文字', '矩形', '圓形'][i] : ['Text', 'Rect', 'Circle'][i]}</button>)}
    </div>
    {layer && <>
    <label className="grid min-w-0 gap-1 text-white/65">
      {isZh ? '圖層' : 'Layer'}
      <select className="w-full rounded-md border border-white/10 bg-[#0b0e14] p-2 text-white" value={index}
        onChange={event => select(Number(event.target.value))}>
        {scene.elements.map((item, i) => <option key={item.id} value={i}>{item.id} · {item.type}</option>)}
      </select>
    </label>
    {layer.type === 'text' && <label className="grid gap-1 text-white/65">
      {isZh ? '文字' : 'Text'}
      <input className="w-full rounded-md border border-white/10 bg-[#0b0e14] p-2 text-white" value={layer.text ?? ''}
        onChange={event => patch({ text: event.target.value })} />
    </label>}
    {layer.type !== 'line' && <MotionColor label={isZh ? '填色' : 'Fill'} value={layer.fill ?? (outline ? 'none' : '#000000')} onChange={fill => patch({ fill })} />}
    <MotionColor label={isZh ? '描邊' : 'Stroke'} value={layer.stroke ?? (outline && (!layer.fill || draw) ? '#000000' : 'none')} onChange={stroke => patch({ stroke, strokeWidth: layer.strokeWidth || 1 })} />
    <div className="grid grid-cols-2 gap-2">
      {fields.map(key => <MotionNumber key={key} label={labels[key][Number(isZh)]} value={layer[key] ?? defaults[key] ?? 0}
        step={key === 'opacity' ? 0.05 : 1} min={key === 'opacity' ? 0 : undefined} max={key === 'opacity' ? 1 : undefined}
        onChange={value => patch({ [key]: value })} />)}
    </div>
    <button type="button" className={`${button} text-red-300`}
      onClick={() => {
        change({ ...scene, elements: scene.elements.filter((_, i) => i !== index) });
        select(Math.max(0, index - 1));
      }}>{isZh ? '移除圖層' : 'Remove layer'}</button>
    </>}
  </div>;
}
