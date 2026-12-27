"use client";

import { recordOutputDownload } from './download-canvas-file';
import { useEffect, useRef, useState } from "react";
import {
  addTemplate,
  createPoster,
  defaultBrand,
  designLayer,
  fitFormat,
  fonts,
  imageLayer,
  reorder,
  type Brand,
  type Layer,
  type Poster,
} from "./image-composer-model";
import {
  composerStore,
  exportImage,
  loadImage,
  readLocalImage,
  type Assets,
  type Draft,
} from "./image-composer-browser";
import { ComposerInspector } from "./image-composer-inspector";
import { ComposerStage } from "./image-composer-stage";
import { ComposerBrands, type ExportBrand } from "./image-composer-brands";

export type ComposerProps = {
  url: string;
  projectId: string;
  onClose: () => void;
  onUploadFiles?: (files: File[]) => Promise<void> | void;
  onExportBrand?: ExportBrand;
};

type Store = Awaited<ReturnType<typeof composerStore>>;
const formats = [
  [1080, 1080],
  [1080, 1350],
  [1080, 1920],
  [1920, 1080],
  [1200, 628],
];

export function ImageComposer({ url, projectId, onClose, onUploadFiles, onExportBrand }: ComposerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [session, setSession] = useState<{ assets: Assets; store?: Store; base: Poster }>();
  const [draft, setDraft] = useState<Draft>();
  const [past, setPast] = useState<Draft[]>([]);
  const [future, setFuture] = useState<Draft[]>([]);
  const [brand, setBrand] = useState(defaultBrand);
  const [brush, setBrush] = useState(48);
  const [masking, setMasking] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mime, setMime] = useState("image/png");
  const file = useRef<HTMLInputElement>(null);
  const mode = useRef("Product");
  const revision = useRef(0);

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    let cancelled = false;
    let store: Store | undefined;
    async function open() {
      const image = await loadImage(url);
      if (cancelled) return;
      store = await composerStore(projectId, url).catch(() => undefined);
      if (cancelled) {
        store?.close();
        return;
      }
      const base = createPoster(image.naturalWidth, image.naturalHeight);
      const assets: Assets = new Map([["source", image]]);
      const saved = store?.draft ?? { doc: base, selected: "source" };
      const sources = new Set(saved.doc.layers.map((l) => (l.kind === "image" ? l.src : undefined)));
      sources.add(store?.brand?.logo);
      await Promise.all(
        [...sources].map(async (src) => {
          if (src) assets.set(src, await loadImage(src));
        }),
      );
      if (cancelled) return;
      setBrand(store?.brand ?? defaultBrand);
      setStatus(
        store
          ? store.draft
            ? "Saved locally"
            : "Local draft"
          : "Storage unavailable · export before closing",
      );
      setSession({ assets, store, base });
      setDraft(saved);
    }
    open().catch(() => {
      if (!cancelled)
        setError(
          "Cannot load this image for editing. Try uploading a local copy. The image host must allow cross-origin access.",
        );
    });
    return () => {
      cancelled = true;
      store?.close();
      modal.close();
    };
  }, [projectId, url]);

  const doc = draft?.doc;
  const layer = doc?.layers.find((l) => l.id === draft?.selected) ?? doc?.layers[0];
  function persist(next: Draft, kit?: Brand) {
    if (!session?.store) return;
    const id = ++revision.current;
    setStatus("Saving…");
    session.store.save(next, kit).then(
      () => {
        if (id === revision.current) setStatus("Saved locally");
      },
      () => {
        if (id === revision.current) setStatus("Save failed · export before closing");
      },
    );
  }
  function apply(next: Draft) {
    setMasking(false);
    setDraft(next);
    persist(next);
  }
  function commit(next: Poster, selected = draft!.selected, keepMask = false) {
    setPast((prev) => [...prev.slice(-39), draft!]);
    setFuture([]);
    apply({ doc: next, selected });
    if (keepMask) setMasking(true);
  }
  function update(next: Layer) {
    commit(
      { ...doc!, layers: doc!.layers.map((l) => (l.id === next.id ? next : l)) },
      next.id,
      masking && !next.hidden,
    );
  }
  function append(next: Poster) {
    commit(next, next.layers[next.layers.length - 1].id);
  }
  function add(next: Layer) {
    append({ ...doc!, layers: [...doc!.layers, next] });
  }
  function changeBrand(next: Brand) {
    setBrand(next);
    persist(draft!, next);
  }
  function insert(src: string, name: string) {
    const image = session!.assets.get(src)!;
    add(imageLayer(doc!, name, src, image.naturalWidth, image.naturalHeight));
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Image operation failed.");
    } finally {
      setBusy(false);
    }
  }
  function pick(name: string) {
    mode.current = name;
    file.current?.click();
  }
  function close() {
    if (
      !busy &&
      ((session?.store && !status.includes("failed")) ||
        !draft ||
        window.confirm("This draft may not be saved. Close anyway?"))
    )
      onClose();
  }
  return (
    <dialog
      ref={dialog}
      aria-label="Image Composer"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      className="fixed inset-0 m-auto h-[95dvh] max-h-none w-[96vw] max-w-none rounded-2xl border border-white/15 bg-[#10141c] text-xs text-white shadow-2xl backdrop:bg-black/85 [color-scheme:dark] [&_button]:cursor-pointer [&_button]:rounded-lg [&_button]:border [&_button]:border-white/10 [&_button]:bg-white/5 [&_button]:px-2.5 [&_button]:py-1.5 [&_button:hover]:bg-white/15 [&_button:disabled]:opacity-40 [&_button[aria-pressed=true]]:text-[#c6f24b] [&_input]:rounded [&_input]:bg-white/10 [&_input]:p-1 [&_input]:accent-[#c6f24b] [&_select]:rounded [&_select]:bg-[#272c34] [&_select]:p-1.5 [&_textarea]:rounded [&_textarea]:bg-white/10 [&_textarea]:p-2"
    >
      <div className="flex h-full flex-col">
        <header className="flex flex-wrap items-center gap-2 border-b border-white/10 p-3">
          <strong className="text-sm">Image Composer</strong>
          <span role="status" className="mr-auto text-white/65">
            {status}
          </span>
          {doc && session && (
            <>
              <button
                disabled={!past.length || busy}
                onClick={() => {
                  setFuture([draft!, ...future]);
                  setPast(past.slice(0, -1));
                  apply(past[past.length - 1]);
                }}
              >
                Undo
              </button>
              <button
                disabled={!future.length || busy}
                onClick={() => {
                  setPast([...past, draft!]);
                  setFuture(future.slice(1));
                  apply(future[0]);
                }}
              >
                Redo
              </button>
              <select
                disabled={busy}
                aria-label="Output dimensions"
                value={`${doc.width}x${doc.height}`}
                onChange={(e) => {
                  const [width, height] = e.target.value.split("x").map(Number);
                  commit(fitFormat(doc, width, height));
                }}
              >
                {[[session.base.width, session.base.height], ...formats].map(([w, h], i) => (
                  <option key={i} value={`${w}x${h}`}>
                    {i === 0 ? "Source · " : ""}
                    {w} × {h}
                  </option>
                ))}
              </select>
              <select aria-label="File format" value={mime} onChange={(e) => setMime(e.target.value)}>
                <option value="image/png">PNG</option>
                <option value="image/webp">WebP</option>
                <option value="image/jpeg">JPEG</option>
              </select>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const output = await exportImage(canvas.current!, mime);
                    const link = document.createElement("a");
                    link.href = URL.createObjectURL(output);
                    link.download = output.name;
                    link.click();
                    recordOutputDownload();
                    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
                  })
                }
              >
                Download
              </button>
              {onUploadFiles && (
                <button
                  className="!bg-[#c6f24b] font-semibold text-black"
                  disabled={busy}
                  onClick={() =>
                    void run(async () =>
                      onUploadFiles([await exportImage(canvas.current!, "image/png")]),
                    )
                  }
                >
                  Add to canvas
                </button>
              )}
            </>
          )}
          <button disabled={busy} onClick={close}>
            Back
          </button>
        </header>
        {error && (
          <p role="alert" className="p-3 text-red-300">
            {error}
          </p>
        )}
        {!doc && !error && <p className="p-4">Loading image…</p>}
        {doc && layer && session && (
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            <ComposerStage
              doc={doc}
              layer={layer}
              assets={session.assets}
              canvas={canvas}
              update={update}
              select={(selected) => setDraft({ doc, selected })}
              brush={masking ? brush : 0}
            />
            <fieldset
              disabled={busy}
              className="flex max-h-[43%] min-w-0 flex-col gap-4 overflow-y-auto border-l border-white/10 p-4 md:max-h-none md:w-72 [&>*]:shrink-0"
            >
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => append(addTemplate(doc, brand))}>Poster</button>
                <button onClick={() => add(designLayer(doc, brand, "text"))}>Text</button>
                <button onClick={() => add(designLayer(doc, brand, "shape"))}>Shape</button>
                <button onClick={() => pick("Product")}>Product</button>
                <button onClick={() => (brand.logo ? insert(brand.logo, "Logo") : pick("Logo"))}>
                  Logo
                </button>
                <input
                  type="file"
                  ref={file}
                  hidden
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const input = e.target.files?.[0];
                    e.target.value = "";
                    if (!input) return;
                    void run(async () => {
                      const { image, src } = await readLocalImage(input);
                      session.assets.set(src, image);
                      if (mode.current === "Logo") changeBrand({ ...brand, logo: src });
                      insert(src, mode.current);
                    });
                  }}
                />
              </div>
              <details>
                <summary className="cursor-pointer font-semibold">Brand kit · this project</summary>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label>
                    Fill{" "}
                    <input
                      type="color"
                      value={brand.color}
                      onChange={(e) => changeBrand({ ...brand, color: e.target.value })}
                    />
                  </label>
                  <label>
                    Text{" "}
                    <input
                      type="color"
                      value={brand.ink}
                      onChange={(e) => changeBrand({ ...brand, ink: e.target.value })}
                    />
                  </label>
                  <select
                    aria-label="Brand font"
                    value={brand.font}
                    onChange={(e) => changeBrand({ ...brand, font: e.target.value as Brand["font"] })}
                  >
                    {fonts.map((font) => (
                      <option key={font}>{font}</option>
                    ))}
                  </select>
                  <button onClick={() => pick("Logo")}>
                    {brand.logo ? "Replace logo" : "Set logo"}
                  </button>
                  <button onClick={() => changeBrand(defaultBrand)}>Reset kit</button>
                </div>
                <ComposerBrands
                  key={projectId}
                  brand={brand}
                  projectId={projectId}
                  change={changeBrand}
                  run={run}
                  onExport={onExportBrand}
                  load={async (kit) => {
                    if (kit.logo) session.assets.set(kit.logo, await loadImage(kit.logo));
                    changeBrand(kit);
                  }}
                />
              </details>
              <section className="grid gap-1 border-t border-white/10 pt-3">
                <strong>Layers · {doc.layers.length}</strong>
                <div className="grid max-h-40 gap-1 overflow-auto">
                  {doc.layers
                    .slice()
                    .reverse()
                    .map((l) => (
                      <button
                        key={l.id}
                        className="truncate text-left"
                        aria-pressed={layer.id === l.id}
                        onClick={() => {
                          setMasking(false);
                          setDraft({ doc, selected: l.id });
                        }}
                      >
                        {l.hidden && "Hidden · "}
                        {l.kind === "text" ? l.text || l.name : l.name}
                      </button>
                    ))}
                </div>
                <div className="flex gap-1">
                  {([1, -1] as const).map((d) => (
                    <button
                      key={d}
                      disabled={!doc.layers[doc.layers.indexOf(layer) + d]}
                      onClick={() => commit(reorder(doc, layer.id, d))}
                    >
                      {d === 1 ? "Up" : "Down"}
                    </button>
                  ))}
                  <button onClick={() => update({ ...layer, hidden: !layer.hidden })}>
                    {layer.hidden ? "Show" : "Hide"}
                  </button>
                  <button
                    disabled={layer.id === "source"}
                    onClick={() =>
                      append({ ...doc, layers: doc.layers.filter((l) => l.id !== layer.id) })
                    }
                  >
                    Delete
                  </button>
                </div>
              </section>
              <ComposerInspector
                layer={layer}
                update={update}
                brand={brand}
                masking={masking}
                toggleMask={() => setMasking(!masking)}
                brush={brush}
                setBrush={setBrush}
              />
              <button onClick={() => commit(session.base, "source")}>Reset to original</button>
            </fieldset>
          </div>
        )}
      </div>
    </dialog>
  );
}
