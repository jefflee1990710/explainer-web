"use client";

// CSS approximation of one libass caption line, shared by the preview and the style picker.
import type { ReactNode } from "react";
import type { CaptionFont } from "@/model/subtitle-look-id";
import { CAPTION_FONTS, sequenceCaptionStyle } from "@/service/canvas/core/subtitle-look-styles";

export function assColor(value: string) {
  const hex = value.replace("&H", "").padStart(8, "0");
  return `rgba(${parseInt(hex.slice(6, 8), 16)},${parseInt(hex.slice(4, 6), 16)},${parseInt(hex.slice(2, 4), 16)},${1 - parseInt(hex.slice(0, 2), 16) / 255})`;
}

// `sample` uses a tiny subset so the picker does not download every full face.
export const captionFontFamily = (font: CaptionFont, sample = false) =>
  font === "sans" ? undefined : `"${CAPTION_FONTS[font][2]}${sample ? " Sample" : ""}", "Noto Sans TC", sans-serif`;

// libass sizes a font by its full line box; these CJK faces use 1.448em.
const LINE_BOX = 1.448;

export function SequenceCaptionText({ look, font, width, height, text, zoom, children }: {
  look: unknown;
  font?: CaptionFont;
  // Output frame in pixels; the nearest size container stands in for it.
  width: number;
  height: number;
  text: string;
  // Picker swatch: magnifies the text and uses the sample subset.
  zoom?: number;
  children?: ReactNode;
}) {
  const style = sequenceCaptionStyle(look, font);
  const short = Math.min(width, height);
  const u = (px: number) => `${((px * (zoom ?? 1)) / width) * 100}cqw`;
  const k = style.art ? short / 1080 : 1;
  const lineBox = Math.max(28, (short / 18) * style.scale);
  const outline = assColor(style.outline);
  const boxed = style.borderStyle === 3;
  const outer = style.art?.outer;
  // CSS strokes straddle the glyph edge, so double them to match the outward ASS border.
  const stroke = (px: number, color: string) => ({ WebkitTextStroke: `${u(px * k * 2)} ${color}`, paintOrder: "stroke fill" as const });
  // A ring of shadows gives art looks the rounded joins libass draws, without miter spikes.
  const ring = (px: number, color: string, shift = 0) => Array.from({ length: 16 }, (_, i) => {
    const a = (i / 8) * Math.PI;
    return `${u((Math.cos(a) * px + shift) * k)} ${u((Math.sin(a) * px + shift) * k)} 0 ${color}`;
  });
  const shadow = style.shadow ? `${u(style.shadow * k)} ${u(style.shadow * k)} ${assColor(style.back)}` : undefined;
  const edge = style.art
    ? { textShadow: [...ring(style.outlineWidth, outline), ...(style.shadow ? ring(style.outlineWidth, assColor(style.back), style.shadow) : [])].join(",") }
    : { ...stroke(style.outlineWidth, outline), textShadow: shadow };
  return (
    <div className="relative isolate whitespace-pre-wrap break-words" style={{
      fontFamily: captionFontFamily(style.font, !!zoom),
      fontSize: u(lineBox / LINE_BOX),
      fontWeight: style.bold ? 700 : 400,
      fontStyle: style.italic ? "italic" : undefined,
      color: assColor(style.primary),
      letterSpacing: u((style.spacing ?? 0) * k),
      lineHeight: LINE_BOX,
    }}>
      {outer ? (
        <span aria-hidden className="absolute inset-0 -z-10" style={{
          color: assColor(outer.color),
          textShadow: ring(outer.width, assColor(outer.color)).join(","),
          filter: outer.blur ? `blur(${u(outer.blur * k * 0.6)})` : undefined,
        }}>{text}</span>
      ) : null}
      <span style={boxed ? {
        background: outline,
        padding: style.art ? `${u(style.outlineWidth * k * 0.5)} ${u(style.outlineWidth * k)}` : "0.1em 0.3em",
        boxDecorationBreak: "clone",
        WebkitBoxDecorationBreak: "clone",
      } : edge}>{children ?? text}</span>
    </div>
  );
}
