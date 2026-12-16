"use client";

import type { ReactNode } from "react";
import { useAgentNavigation } from "./canvas-agent-navigation";

export function CanvasAgentNodeLink({ ids, children, title }: {
  ids: readonly string[]; children: ReactNode; title?: string;
}) {
  const nav = useAgentNavigation();
  if (!nav || !ids.length) return <>{children}</>;
  return <button type="button" title={title} className="max-w-full cursor-pointer rounded text-left text-[#d4f57a] hover:underline focus-visible:outline-2 focus-visible:outline-[#c6f24b]"
    onMouseEnter={() => nav.show(ids, false)} onMouseLeave={nav.leave}
    onFocus={() => nav.show(ids, false)} onBlur={nav.leave}
    onClick={() => nav.show(ids, true)}>{children}</button>;
}
