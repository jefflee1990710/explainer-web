"use client";

import { BrandLoadingIndicator } from "@/presentation/components/brand-loading-indicator";
import { useI18n } from "@/presentation/components/i18n-provider";
import { StudioSkel } from "@/presentation/studio/studio-skel";

// Loading stand-in for library pages such as characters, output, and settings.
export function StudioLibrarySkeleton() {
  const { t } = useI18n();

  return (
    <div className="space-y-6" aria-busy="true">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2.5">
          <StudioSkel className="h-8 w-48 rounded-xl" />
          <StudioSkel className="h-4 w-72 max-w-full rounded-lg" />
        </div>
        <div className="flex items-center gap-3">
          <BrandLoadingIndicator size="sm" />
          <span className="sr-only">{t("common.loading")}</span>
          <StudioSkel className="h-10 w-32 rounded-xl" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <article
            key={index}
            className="overflow-hidden rounded-2xl border border-[var(--studio-line)] bg-[var(--studio-panel)]"
          >
            <StudioSkel className="aspect-[4/3] w-full rounded-none" />
            <div className="space-y-2 p-3">
              <StudioSkel className="h-4 w-3/4 rounded-md" />
              <StudioSkel className="h-3 w-1/2 rounded-md" />
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
