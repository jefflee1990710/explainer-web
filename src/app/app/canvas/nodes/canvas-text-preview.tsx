"use client";

// A non-scrollable field preview lets wheel events reach the canvas.
import type { ButtonHTMLAttributes } from "react";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  value: string;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
};

export function CanvasTextPreview({ value, placeholder, multiline = true, rows = 3, className, style, ...props }: Props) {
  // Keep the expanded preview at every zoom level.
  rows *= 2;
  // Existing field styles contain nowheel; it must never reach a canvas preview.
  const fieldClass = className?.split(/\s+/).filter((token) => token !== "nowheel").join(" ") ?? "";
  return (
    <button
      {...props}
      type="button"
      className={`${fieldClass} nodrag w-full min-w-0 cursor-pointer text-left disabled:cursor-not-allowed disabled:opacity-50`}
      style={{ ...style, overflow: "hidden", resize: "none" }}
    >
      <span
        className={value ? "block" : "block text-white/30"}
        style={multiline
          ? { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: rows, whiteSpace: "pre-wrap", overflow: "hidden", overflowWrap: "anywhere", minHeight: `${rows}lh` }
          : { display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minHeight: "1lh" }}
      >
        {value || placeholder || "\u00a0"}
      </span>
    </button>
  );
}
