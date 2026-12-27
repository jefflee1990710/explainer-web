"use client";

import { BrandLoadingIndicator } from "@/presentation/components/brand-loading-indicator";
import { useI18n } from "@/presentation/components/i18n-provider";
import { StudioSkel } from "@/presentation/studio/studio-skel";

// Loading stand-in for the canvas editor: top bar, model rail, and dotted stage.
export function StudioCanvasEditorSkeleton() {
  const { t } = useI18n();

  return (
    <div
      className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-[#0b0e13] text-white"
      aria-busy="true"
    >
      <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-white/8 bg-[#0e121a] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <StudioSkel dark className="h-8 w-8 rounded-lg" />
          <StudioSkel dark className="h-4 w-36 rounded-md" />
        </div>
        <div className="flex items-center gap-2">
          <StudioSkel dark className="hidden h-8 w-20 rounded-lg sm:block" />
          <div className="h-8 w-20 rounded-lg bg-[#c6f24b]/85" aria-hidden />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[340px] shrink-0 flex-col gap-3 border-r border-white/8 bg-[#0e121a] p-3 md:flex">
          <StudioSkel dark className="h-9 w-full rounded-xl" />
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 6 }, (_, index) => (
              <StudioSkel key={index} dark className="h-20 rounded-xl" />
            ))}
          </div>
        </aside>

        <div className="relative grid min-w-0 flex-1 place-items-center bg-[radial-gradient(#ffffff14_1px,transparent_1px)] bg-size-[18px_18px]">
          <BrandLoadingIndicator label={t("common.loading")} size="lg" />
        </div>
      </div>
    </div>
  );
}
