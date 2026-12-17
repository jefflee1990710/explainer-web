"use client";

import type { ReactNode } from "react";
import { Tabs } from "radix-ui";

export function CanvasShareTabs({ isZh, links, members, plaza }: {
  isZh: boolean;
  links: ReactNode;
  members: ReactNode;
  plaza: ReactNode;
}) {
  const tabs = [
    { value: "links", label: isZh ? "公開連結" : "Public link", content: links },
    { value: "members", label: isZh ? "成員" : "Members", content: members },
    { value: "plaza", label: isZh ? "Canvas 廣場" : "Canvas Plaza", content: plaza },
  ];

  return (
    <Tabs.Root defaultValue="links" className="mt-4" onValueChange={(value) => {
      if (value !== "links") document.querySelector<HTMLVideoElement>('#canvas-share-links video')?.pause();
    }}>
      <Tabs.List aria-labelledby="canvas-share-title" className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-black/20 p-1">
        {tabs.map(({ value, label }) => (
          <Tabs.Trigger key={value} value={value} className="rounded-lg py-2 text-xs font-semibold text-white/65 transition-colors hover:bg-white/5 hover:text-white data-[state=active]:bg-[#c6f24b] data-[state=active]:text-black">
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {/* Keep unsaved review and publishing drafts when switching tabs. */}
      {tabs.map(({ value, content }) => (
        <Tabs.Content key={value} value={value} forceMount className="data-[state=inactive]:hidden">
          {content}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
