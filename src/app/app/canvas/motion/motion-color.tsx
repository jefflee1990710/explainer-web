export function MotionColor({ label, value, onChange }: {
  label: string; value: string; onChange: (value: string) => void;
}) {
  const color = /^#[a-f\d]{3,4}$/i.test(value) ? value.slice(0, 4).replace(/[a-f\d]/gi, '$&$&')
    : value.startsWith('#') ? value.slice(0, 7) : '#000000';
  return <label className="flex items-center justify-between gap-2 text-white/70">
    {label}
    <span className="flex items-center gap-2">
      <span className="max-w-28 truncate font-mono">{value}</span>
      <input className="h-7 w-10 cursor-pointer bg-transparent" type="color" value={color}
        onChange={event => onChange(event.target.value)} />
    </span>
  </label>;
}
