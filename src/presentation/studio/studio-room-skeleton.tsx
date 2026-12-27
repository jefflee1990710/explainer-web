"use client";

import { BrandLoadingIndicator } from "@/presentation/components/brand-loading-indicator";
import { useI18n } from "@/presentation/components/i18n-provider";
import { StudioSkel } from "@/presentation/studio/studio-skel";

// Loading stand-in for the fitting room: header plus wardrobe, preview, and history.
export function StudioRoomSkeleton() {
  const { t } = useI18n();

  return (
    <div
      className="flex h-full min-h-0 w-full flex-1 flex-col bg-[var(--studio-canvas)]"
      aria-busy="true"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--studio-line)] px-3 py-2">
        <div className="flex items-center gap-3">
          <StudioSkel className="h-9 w-9 rounded-xl" />
          <StudioSkel className="h-4 w-32 rounded-md" />
        </div>
        <div className="flex items-center gap-2">
          <BrandLoadingIndicator size="sm" />
          <span className="sr-only">{t("common.loading")}</span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="flex w-full shrink-0 flex-col gap-3 border-b border-[var(--studio-line)] bg-[var(--studio-panel)] p-3 lg:w-64 lg:border-r lg:border-b-0">
          <StudioSkel className="h-4 w-20 rounded-md" />
          <div className="grid grid-cols-3 gap-2 lg:grid-cols-2">
            {Array.from({ length: 6 }, (_, index) => (
              <StudioSkel key={index} className="aspect-square rounded-xl" />
            ))}
          </div>
        </aside>

        <div className="grid min-h-[18rem] min-w-0 flex-1 place-items-center p-4">
          <StudioSkel className="aspect-[3/4] w-full max-w-sm rounded-2xl" />
        </div>

        <aside className="hidden w-72 shrink-0 flex-col gap-3 border-l border-[var(--studio-line)] bg-[var(--studio-panel)] p-3 lg:flex">
          <StudioSkel className="h-4 w-16 rounded-md" />
          {Array.from({ length: 4 }, (_, index) => (
            <StudioSkel key={index} className="h-20 rounded-xl" />
          ))}
        </aside>
      </div>
    </div>
  );
}
