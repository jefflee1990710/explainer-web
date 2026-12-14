"use client";

import { useState } from "react";
import {
  brandExport,
  brandSnapshot,
  type Brand,
  type BrandNodes,
} from "@/model/canvas-brand";
import {
  deleteBrandKit,
  listBrandKits,
  loadBrandKit,
  saveBrandKit,
} from "@/presentation/actions/canvas-brand-kits";

export type ExportBrand = (
  build: (position: { x: number; y: number }) => BrandNodes,
) => void;
const fields = {
  voice: "Brand voice",
  audience: "Audience",
  visualStyle: "Visual style",
  cta: "Call to action",
  prompt: "Reusable prompt",
} as const;

export function ComposerBrands({
  brand,
  projectId,
  change,
  load,
  onExport,
  run,
}: {
  brand: Brand;
  projectId: string;
  change: (next: Brand) => void;
  load: (next: Brand) => Promise<void>;
  onExport?: ExportBrand;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [team, setTeam] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const scope = team ? projectId : null;
  const title = name.trim();
  function perform(action: () => Promise<string>) {
    setNotice("");
    void run(async () => {
      try {
        setNotice(await action());
      } catch {
        setNotice(
          "Could not update kits. Check access and logo size, then try again.",
        );
      }
    });
  }
  function save(withLogo: boolean) {
    if (
      (team || names.includes(title)) &&
      !window.confirm(
        `Save “${title}” to ${team ? "this canvas team" : "personal kits"} ${withLogo ? "with logo" : "without logo"}? This replaces any kit with that name.`,
      )
    )
      return;
    perform(async () => {
      await saveBrandKit(
        scope,
        title,
        brandSnapshot(brand, withLogo),
        withLogo,
      );
      setNames([title, ...names.filter((n) => n !== title)]);
      return team
        ? "Shared with canvas owner and editors."
        : "Saved privately across projects.";
    });
  }
  return (
    <div className="mt-3 grid gap-2">
      {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
        <label key={key}>
          {fields[key]}
          <textarea
            className="block w-full rounded border border-white/10 bg-black/25 p-1.5"
            rows={key === "prompt" ? 3 : 1}
            maxLength={key === "prompt" ? 4000 : 500}
            value={brand[key] ?? ""}
            onChange={(e) => change({ ...brand, [key]: e.target.value })}
          />
        </label>
      ))}
      {onExport && (
        <button
          onClick={() => {
            onExport((position) => brandExport(brand, position));
            setNotice(
              "Added prompt and settings to canvas. No logo or generation.",
            );
          }}
        >
          Add brief to canvas · Prompt + Settings
        </button>
      )}
      <strong className="border-t border-white/10 pt-2">Saved kits</strong>
      <select
        aria-label="Kit library"
        value={team ? "team" : "personal"}
        onChange={(e) => {
          setTeam(e.target.value === "team");
          setNames([]);
          setName("");
          setNotice("");
        }}
      >
        <option value="personal">Personal · all projects</option>
        {/^[a-f0-9]{24}$/.test(projectId) && (
          <option value="team">Team · this canvas</option>
        )}
      </select>
      {team && (
        <span>Owner and editors can use, replace or delete shared copies.</span>
      )}
      <button
        onClick={() =>
          perform(async () => {
            const list = await listBrandKits(scope);
            setNames(list);
            return list.length ? "Choose a kit to load." : "No kits saved yet.";
          })
        }
      >
        Browse saved kits
      </button>
      {names.map((n) => (
        <div key={n} className="flex min-w-0 gap-1">
          <button
            className="flex-1 truncate"
            title={n}
            onClick={() =>
              perform(async () => {
                await load(await loadBrandKit(scope, n));
                setName(n);
                return "Loaded into this local project.";
              })
            }
          >
            {n}
          </button>
          <button
            aria-label={`Delete ${n}`}
            onClick={() => {
              if (
                window.confirm(
                  `Delete “${n}” from ${team ? "this canvas team" : "personal kits"}?`,
                )
              )
                perform(async () => {
                  await deleteBrandKit(scope, n);
                  setNames(names.filter((item) => item !== n));
                  return "Kit deleted.";
                });
            }}
          >
            Delete
          </button>
        </div>
      ))}
      <input
        placeholder="Kit name"
        aria-label="Kit name"
        maxLength={64}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button disabled={!title} onClick={() => save(false)}>
        {team ? "Share with team" : "Save privately"} · without logo
      </button>
      {brand.logo && (
        <button
          disabled={!title || brand.logo.length > 2800000}
          onClick={() => save(true)}
        >
          {team ? "Share with team" : "Save privately"} · include logo (≤2 MB)
        </button>
      )}
      <span role="status">{notice}</span>
    </div>
  );
}
