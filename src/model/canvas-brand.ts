import { z } from "zod";

export const brandFonts = [
  "Arial",
  "Georgia",
  "Impact",
  "Verdana",
  "Courier New",
  "system-ui",
] as const;
const hex = z.string().regex(/^#[\da-f]{6}$/i);
const brief = z.string().max(500).optional();
export const brandSchema = z.object({
  font: z.enum(brandFonts),
  color: hex,
  ink: hex,
  voice: brief,
  audience: brief,
  visualStyle: brief,
  cta: brief,
  prompt: z.string().max(4000).optional(),
  logo: z
    .string()
    .max(2_800_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/)
    .optional(),
});
export type Brand = z.infer<typeof brandSchema>;

// Omit the logo from the request itself unless the user included it for this save.
export function brandSnapshot(brand: Brand, includeLogo: boolean): Brand {
  const copy = { ...brand };
  if (includeLogo !== true) delete copy.logo;
  return brandSchema.parse(copy);
}

export function brandExport(brand: Brand, position: { x: number; y: number }) {
  const vars = {
    brand_voice: brand.voice ?? "",
    brand_audience: brand.audience ?? "",
    brand_style: brand.visualStyle ?? "",
    brand_cta: brand.cta ?? "",
    brand_font: brand.font,
    brand_fill: brand.color,
    brand_ink: brand.ink,
    brand_prompt: brand.prompt ?? "",
  };
  const text = Object.entries(vars)
    .filter(([, value]) => value.trim())
    .map(([key, value]) =>
      key === "brand_prompt" ? value : `${key.slice(6)}: ${value}`,
    )
    .join("\n");
  return [
    {
      id: `prompt-${crypto.randomUUID()}`,
      type: "prompt",
      position,
      data: { label: "Brand prompt", text },
    },
    {
      id: `settings-${crypto.randomUUID()}`,
      type: "settings",
      position: { ...position, x: position.x + 440 },
      data: { label: "Brand settings", settings: { vars } },
    },
  ] as const;
}
export type BrandNodes = ReturnType<typeof brandExport>;
