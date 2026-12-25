export function MotionNumber({ label, value, min, max, step = 1, onChange }: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange: (value: number) => void;
}) {
  return <label className="grid min-w-0 gap-1 text-white/65">
    {label}
    <input type="number" className="w-full rounded-md border border-white/10 bg-[#0b0e14] px-2 py-1.5 text-white"
      min={min} max={max} step={step} value={value}
      onChange={event => {
        const next = event.currentTarget.valueAsNumber;
        if (Number.isFinite(next)) onChange(next);
      }} />
  </label>;
}
