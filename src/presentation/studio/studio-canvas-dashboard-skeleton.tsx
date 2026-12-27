"use client";

import { BrandLoadingIndicator } from "@/presentation/components/brand-loading-indicator";
import { useI18n } from "@/presentation/components/i18n-provider";
import { StudioSkel } from "@/presentation/studio/studio-skel";

const NAV_WIDTHS = ["w-28", "w-24", "w-20", "w-32", "w-24", "w-28"];
const STARTER_COUNT = 5;
const CARD_COUNT = 6;

// Loading stand-in for the canvas library: side nav, templates, and project cards.
export function StudioCanvasDashboardSkeleton() {
  const { t } = useI18n();

  return (
    <div
      className="flex h-full min-h-0 w-full flex-1 flex-col bg-[#10141c] text-white"
      aria-busy="true"
    >
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-white/10 px-4 md:hidden">
        <StudioSkel dark className="h-4 w-4 rounded" />
        <StudioSkel dark className="h-4 w-28 rounded-md" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r border-white/10 bg-[#0c1017] px-3 py-5 md:flex lg:w-64">
          <div className="space-y-3">
            <StudioSkel dark className="mx-3 h-5 w-16 rounded-md" />
            {NAV_WIDTHS.slice(0, 3).map((width) => (
              <div key={width} className="flex h-10 items-center gap-3 px-3">
                <StudioSkel dark className="h-4 w-4 rounded" />
                <StudioSkel dark className={`h-3.5 ${width} rounded-md`} />
              </div>
            ))}
          </div>
          <div className="space-y-3">
            <StudioSkel dark className="mx-3 h-3 w-20 rounded-md" />
            {NAV_WIDTHS.slice(3).map((width) => (
              <div key={width} className="flex h-10 items-center gap-3 px-3">
                <StudioSkel dark className="h-4 w-4 rounded" />
                <StudioSkel dark className={`h-3.5 ${width} rounded-md`} />
              </div>
            ))}
          </div>
        </aside>

        <section className="min-h-0 min-w-0 flex-1 overflow-hidden p-4 sm:p-6 lg:p-8">
          <span className="sr-only">{t("common.loading")}</span>

          <header className="mb-6 flex flex-wrap items-center gap-3">
            <div className="flex min-w-0 basis-full items-center gap-3 lg:flex-1">
              <BrandLoadingIndicator size="sm" />
              <StudioSkel dark className="h-7 w-36 rounded-lg lg:h-8 lg:w-44" />
            </div>
            <StudioSkel dark className="h-10 min-w-0 basis-full rounded-xl sm:ml-auto sm:basis-56" />
            <StudioSkel dark className="h-10 w-24 rounded-xl" />
            <div className="h-10 w-28 rounded-xl bg-[#c6f24b]/85" aria-hidden />
          </header>

          <div className="mb-7 border-b border-white/10 pb-6">
            <StudioSkel dark className="mb-3 h-5 w-32 rounded-md" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
              {Array.from({ length: STARTER_COUNT }, (_, index) => (
                <div
                  key={index}
                  className="overflow-hidden rounded-2xl border border-white/10 bg-[#141925]"
                >
                  <StudioSkel dark className="aspect-video w-full rounded-none" />
                  <div className="space-y-2 px-4 py-4">
                    <StudioSkel dark className="h-4 w-3/4 rounded-md" />
                    <StudioSkel dark className="h-3 w-full rounded-md" />
                    <StudioSkel dark className="h-3 w-2/3 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-5">
            {Array.from({ length: CARD_COUNT }, (_, index) => (
              <article
                key={index}
                className="rounded-2xl border border-white/10 bg-white/[.035] p-2 pb-3"
              >
                <StudioSkel dark className="aspect-video w-full rounded-xl" />
                <StudioSkel dark className="mt-3 ml-2 h-4 w-2/3 rounded-md" />
                <StudioSkel dark className="mt-2 ml-2 h-3 w-1/2 rounded-md" />
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
