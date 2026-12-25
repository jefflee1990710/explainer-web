"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { commerceTemplates, commerceLocale, guidePath } from '@/service/canvas/commerce/catalog';
import { canvasPageHref } from "@/app/app/canvas/canvas-href";
import { copyPlazaAction, readPlazaAction } from "@/presentation/actions/canvas-plaza";
import { useI18n } from "@/presentation/components/i18n-provider";
import { PlazaMedia } from "./plaza-media";

// Keep React Flow and the node catalog out of the gallery's initial bundle.
const Preview = dynamic(() => import("@/app/app/canvas/canvas-history-preview-canvas").then(m => m.CanvasHistoryPreviewCanvas), { ssr: false });
type Detail = Awaited<ReturnType<typeof readPlazaAction>>;

export function PlazaDialog({ id, signedIn, onDismiss }: { id: string; signedIn: boolean; onDismiss: () => void }) {
  const { locale } = useI18n();
  const zh = locale.startsWith("zh");
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<Detail | "failed">();
  const [attempt, setAttempt] = useState(0);
  const [copy, setCopy] = useState<"idle" | "busy" | "failed">("idle");

  useEffect(() => {
    const element = dialog.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    let active = true;
    readPlazaAction(id).then(item => {
      if (active) setDetail(item);
    }).catch(() => { if (active) setDetail("failed"); });
    return () => { active = false; };
  }, [id, attempt]);

  function reload() {
    setDetail(undefined);
    setCopy("idle");
    setAttempt(n => n + 1);
  }

  const template = commerceTemplates.find(t => t.id === id);
  async function start(item: NonNullable<Detail>, quick = false) {
    if (quick && !signedIn && template) {
      router.push(`/sign-in?next=${encodeURIComponent(guidePath(template.slug, commerceLocale(locale)))}`);
      return;
    }
    if (!signedIn) {
      const next = `/canvas-plaza?${new URLSearchParams({ id: item.id, hl: locale })}`;
      router.push(`/sign-in?next=${encodeURIComponent(next)}`);
      return;
    }
    setCopy("busy");
    try {
      const projectId = await copyPlazaAction(item.id, item.version);
      if (dialog.current?.open) router.push(canvasPageHref(projectId, { hl: locale, quick: quick ? '1' : undefined }));
    } catch {
      setCopy("failed");
    }
  }

  const item = detail === "failed" ? null : detail;
  return (
    <dialog ref={dialog} aria-label={item?.title ?? (zh ? "作品預覽" : "Canvas preview")}
      onCancel={event => { event.preventDefault(); onDismiss(); }}
      onClick={event => { if (event.target === event.currentTarget) onDismiss(); }}
      className="fixed inset-0 m-auto h-dvh max-h-dvh w-full max-w-none overflow-hidden bg-[#10141c] p-0 text-white backdrop:bg-black/75 sm:h-[88dvh] sm:w-[94vw] sm:max-w-[1500px] sm:rounded-2xl sm:border sm:border-white/10">
      <button type="button" aria-label={zh ? "關閉" : "Close"} onClick={onDismiss}
        className="absolute top-3 right-3 z-20 grid size-10 cursor-pointer place-items-center rounded-full border border-white/15 bg-black/80 text-white hover:bg-zinc-700 focus-visible:outline-[#A3FF47]">
        <X size={19} aria-hidden />
      </button>
      {item ? (
        <div className="grid h-full grid-cols-1 grid-rows-[38dvh_auto] overflow-y-auto overscroll-contain lg:grid-cols-[1fr_minmax(22rem,32%)] lg:grid-rows-1 lg:overflow-hidden">
          <div className="min-h-0 min-w-0 bg-[#0b0e14]">
            <Preview view={item.view} locale={locale} emptyLabel={zh ? "此畫布沒有節點" : "This canvas is empty"} />
          </div>
          <section className="flex min-w-0 flex-col border-t border-white/10 lg:min-h-0 lg:border-t-0 lg:border-l">
            <div className="flex-1 space-y-5 p-5 lg:overflow-y-auto lg:p-7">
              <h2 className="pr-10 text-2xl font-bold tracking-tight wrap-anywhere">{item.title}</h2>
              <p className="text-sm leading-6 whitespace-pre-wrap text-zinc-300 wrap-anywhere">{item.description}</p>
              <div className="overflow-hidden rounded-lg bg-black">
                <PlazaMedia {...item.result} title={item.title} />
              </div>
            </div>
            <div className="space-y-3 border-t border-white/10 p-5 lg:p-7">
              <p className="text-sm leading-5 text-zinc-300">{zh ? "私人副本只保留工作流程，不含媒體。請自行加入素材，確認執行後才會使用額度。" : "Your private copy includes the workflow without media. Add your own files. Credits are only used when you confirm a run."}</p>
              {copy === "failed" && <p role="alert" className="text-sm text-rose-300">
                {zh ? "無法建立副本，作品可能已更新或下架。" : "Couldn’t copy this canvas. It may have changed or been removed."}{" "}
                <button type="button" className="cursor-pointer underline" onClick={reload}>{zh ? "重新載入" : "Reload preview"}</button>
              </p>}
              {template && <button type="button" disabled={copy === 'busy'} onClick={() => start(item, true)}
                className="w-full cursor-pointer rounded-full border border-[#A3FF47] py-3 font-bold text-[#A3FF47] hover:bg-white/10 disabled:opacity-60">
                {zh ? '快速使用' : 'Quick Run'}
              </button>}
              <button type="button" disabled={copy === "busy"} onClick={() => start(item)}
                className="w-full cursor-pointer rounded-full bg-[#A3FF47] py-3 font-bold text-[#12141c] hover:brightness-95 focus-visible:outline-offset-4 disabled:opacity-60">
                {copy === "busy" ? (zh ? "正在建立副本…" : "Creating copy…") : template ? (zh ? '完整 Canvas' : 'Open full canvas') : (zh ? "立即開始" : "Start now")}
              </button>
            </div>
          </section>
        </div>
      ) : (
        <div className="grid h-full place-content-center gap-4 px-6 text-center text-zinc-300" role="status">
          {detail === undefined ? (zh ? "載入作品中…" : "Loading canvas…") : detail === null ? (zh ? "這個作品已下架或不存在。" : "This canvas is no longer available.") : (zh ? "無法載入作品。" : "Couldn’t load this canvas.")}
          {detail === "failed" && <button type="button" onClick={reload} className="cursor-pointer font-semibold text-[#A3FF47]">{zh ? "重試" : "Retry"}</button>}
        </div>
      )}
    </dialog>
  );
}
