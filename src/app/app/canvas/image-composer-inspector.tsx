import { fonts, type Brand, type Layer } from "./image-composer-model";

// Keep numeric controls usable for exact placement as well as pointer edits.
export function ComposerInspector({
  layer,
  update,
  brand,
  masking,
  toggleMask,
  brush,
  setBrush,
}: {
  layer: Layer;
  update: (layer: Layer) => void;
  brand: Brand;
  masking: boolean;
  toggleMask: () => void;
  brush: number;
  setBrush: (value: number) => void;
}) {
  return (
    <section className="grid gap-3 border-t border-white/10 pt-3">
      <strong>{layer.name}</strong>
      {layer.kind === "text" && (
        <>
          <textarea
            aria-label="Text"
            rows={2}
            maxLength={2000}
            value={layer.text}
            onChange={(e) => update({ ...layer, text: e.target.value })}
          />
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Font"
              value={layer.font}
              onChange={(e) => update({ ...layer, font: e.target.value })}
            >
              {fonts.map((font) => (
                <option key={font}>{font}</option>
              ))}
            </select>
            <input
              className="w-16"
              aria-label="Font size"
              type="number"
              min={1}
              max={4096}
              value={Math.round(layer.size)}
              onChange={(e) => update({ ...layer, size: Math.min(4096, Math.max(1, +e.target.value)) })}
            />
            <button aria-pressed={layer.bold} onClick={() => update({ ...layer, bold: !layer.bold })}>
              Bold
            </button>
            {(["left", "center", "right"] as const).map((align) => (
              <button
                key={align}
                aria-pressed={layer.align === align}
                onClick={() => update({ ...layer, align })}
              >
                {align}
              </button>
            ))}
          </div>
          <span className="text-white/60">Text fits the box. Use Enter for line breaks.</span>
        </>
      )}
      {layer.kind === "shape" && (
        <button onClick={() => update({ ...layer, ellipse: !layer.ellipse })}>
          {layer.ellipse ? "Use rectangle" : "Use ellipse"}
        </button>
      )}
      {layer.kind !== "image" ? (
        <div className="flex items-center gap-2">
          Fill{" "}
          <input
            aria-label="Layer color"
            type="color"
            value={layer.color}
            onChange={(e) => update({ ...layer, color: e.target.value })}
          />
          <button
            onClick={() =>
              update({
                ...layer,
                color: layer.kind === "text" ? brand.ink : brand.color,
                ...(layer.kind === "text" ? { font: brand.font } : {}),
              })
            }
          >
            Apply brand
          </button>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <button disabled={layer.hidden} aria-pressed={masking} onClick={toggleMask}>
              {masking ? "Finish mask" : "Draw mask"}
            </button>
            <button disabled={!layer.strokes.length} onClick={() => update({ ...layer, strokes: [] })}>
              Clear mask
            </button>
          </div>
          {masking && (
            <label>
              Erase brush · {brush}px
              <input
                className="w-full"
                type="range"
                min={1}
                max={400}
                value={brush}
                onChange={(e) => setBrush(+e.target.value)}
              />
            </label>
          )}
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        {(["x", "y", "w", "h"] as const).map((k) => (
          <label
            key={`${layer.id}-${k}-${Math.round(layer[k])}`}
            className="flex items-center gap-2 uppercase"
          >
            {k}
            <input
              className="w-20"
              type="number"
              defaultValue={Math.round(layer[k])}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const value = e.target.valueAsNumber;
                if (!Number.isFinite(value)) {
                  e.target.value = String(Math.round(layer[k]));
                  return;
                }
                const resize = k === "w" || k === "h";
                const size = Math.min(16384, Math.max(resize ? 1 : -16384, value));
                if (resize && layer.kind === "image") {
                  const factor = size / layer[k];
                  update({ ...layer, w: layer.w * factor, h: layer.h * factor });
                } else update({ ...layer, [k]: size });
              }}
            />
          </label>
        ))}
      </div>
      <label>
        Opacity · {Math.round(layer.opacity * 100)}%
        <input
          type="range"
          className="w-full"
          value={layer.opacity * 100}
          onChange={(e) => update({ ...layer, opacity: +e.target.value / 100 })}
        />
      </label>
    </section>
  );
}
