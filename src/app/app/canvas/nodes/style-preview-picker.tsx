"use client";

import { CanvasPreviewSelect } from "./canvas-preview-select";
import { videoStyleOptions } from "./video-style-options";

// Sketch and image transfer share the same automatic choice and system styles.
export function StylePreviewPicker({ value, onChange, isZh }: {
  value: string;
  onChange: (id: string) => void;
  isZh: boolean;
}) {
  return (
    <CanvasPreviewSelect
      ariaLabel={isZh ? "風格" : "Style"}
      value={value}
      onChange={onChange}
      options={[
        { value: "auto", label: isZh ? "自動" : "Automatic" },
        ...videoStyleOptions(isZh).map(({ id, label, previewUrl }) => ({ value: id, label, previewUrl })),
      ]}
    />
  );
}
