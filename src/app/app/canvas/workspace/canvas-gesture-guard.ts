// Block browser history overscroll without stopping React Flow's wheel listener.
export function guardCanvasHistorySwipe(canvas: HTMLElement): () => void {
  const document = canvas.ownerDocument;
  const view = document.defaultView;
  const roots = [document.documentElement, document.body];
  const previous = roots.map((root) => root.style.overscrollBehaviorX);
  roots.forEach((root) => { root.style.overscrollBehaviorX = "none"; });

  const onWheel = (event: WheelEvent) => {
    if (!event.cancelable || event.ctrlKey || event.deltaX === 0) return;
    let element = event.target as HTMLElement | null;
    // Native controls can consume horizontal scrolling; guard only their boundary.
    while (element && element !== canvas) {
      const overflow = view?.getComputedStyle(element).overflowX;
      if (overflow === "auto" || overflow === "scroll") {
        const remaining = event.deltaX < 0
          ? element.scrollLeft > 0
          : element.scrollLeft + element.clientWidth < element.scrollWidth;
        if (remaining) return;
      }
      element = element.parentElement;
    }
    event.preventDefault();
  };
  canvas.addEventListener("wheel", onWheel, { passive: false, capture: true });
  return () => {
    canvas.removeEventListener("wheel", onWheel, { capture: true });
    roots.forEach((root, index) => { root.style.overscrollBehaviorX = previous[index]; });
  };
}
