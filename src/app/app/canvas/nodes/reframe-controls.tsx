import { CAMERA_LIMITS, type CameraV1 } from '@/service/canvas/core/depth-reframe';
import { focalToFov, fovToFocal, preset, PRESETS, type Preset } from './reframe-camera';

const zhPresets: Record<Preset, string> = {
  Original: '原機位', 'Slight Left': '略偏左', 'Slight Right': '略偏右', 'High Angle': '俯拍',
  'Low Angle': '仰拍', 'Close Up': '近拍', 'Wide Shot': '遠景',
};
const labels = {
  orbitX: ['Orbit X', '水平環繞'], orbitY: ['Orbit Y', '垂直環繞'],
  truck: ['Truck', '左右平移'], pedestal: ['Pedestal', '上下平移'], distance: ['Dolly / Distance', '推拉／距離'],
  pan: ['Pan', '水平搖鏡'], tilt: ['Tilt', '垂直搖鏡'], roll: ['Roll', '翻滾'],
  focalLength: ['Focal length (mm)', '焦距 (mm)'], fov: ['FOV (°)', '視角 (°)'],
  strength: ['Depth strength', '深度強度'], amplitude: ['Motion amplitude', '位移幅度'],
  pivotU: ['Pivot U', '支點 U'], pivotV: ['Pivot V', '支點 V'],
} satisfies Record<keyof typeof CAMERA_LIMITS | 'fov', string[]>;

export const button = 'rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/15 disabled:opacity-40';

export function ReframeControls({ camera, isZh, onChange }: {
  camera: CameraV1; isZh: boolean; onChange: (next: CameraV1) => void;
}) {
  return <>
    <div className="mb-4 flex flex-wrap gap-1.5">
      {PRESETS.map(name => <button key={name} type="button" className={button} onClick={() => onChange(preset(name))}>
        {isZh ? zhPresets[name] : name}
      </button>)}
    </div>
    {(Object.keys(labels) as (keyof typeof labels)[]).map(key => {
      const [min, max] = key === 'fov' ? [focalToFov(70), focalToFov(20)] : CAMERA_LIMITS[key];
      const value = key === 'fov' ? focalToFov(camera.focalLength) : camera[key];
      const digits = max > 2 ? 1 : 3;
      return <label key={key} className="mb-2 grid grid-cols-[1fr_auto] gap-x-2 text-white/80">
        {labels[key][isZh ? 1 : 0]}<span className="tabular-nums text-white">{value.toFixed(digits)}</span>
        <input type="range" className="col-span-2 h-5 w-full accent-[#c6f24b]" min={min} max={max} step={10 ** -digits} value={value}
          onChange={e => {
            const n = e.target.valueAsNumber;
            // FOV is another view of the same lens, not a second persisted value.
            onChange(key === 'fov' ? { ...camera, focalLength: Math.min(70, Math.max(20, fovToFocal(n))) } : { ...camera, [key]: n });
          }} />
      </label>;
    })}
  </>;
}
