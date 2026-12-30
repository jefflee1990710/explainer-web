'use client';

const fieldClass =
  "nodrag rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90";

// Corner and frame pickers for the talking-head overlay node.
export function TalkingHeadPipFields({
  isZh,
  toolParams,
  onToolParam,
}: {
  isZh: boolean;
  toolParams: Record<string, unknown>;
  onToolParam: (key: string, value: unknown) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <label className="flex flex-col gap-1 text-[10px] text-white/50">
        {isZh ? "位置" : "Position"}
        <select
          value={String(toolParams.ffmpegOverlayPosition ?? "bottom-right")}
          onChange={(e) => onToolParam("ffmpegOverlayPosition", e.target.value)}
          className={`${fieldClass} cursor-pointer`}
        >
          <option value="top-left">{isZh ? "左上" : "Top left"}</option>
          <option value="top-right">{isZh ? "右上" : "Top right"}</option>
          <option value="bottom-left">{isZh ? "左下" : "Bottom left"}</option>
          <option value="bottom-right">{isZh ? "右下" : "Bottom right"}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[10px] text-white/50">
        {isZh ? "畫框" : "Frame"}
        <select
          value={String(toolParams.ffmpegPipFrame ?? "circle")}
          onChange={(e) => onToolParam("ffmpegPipFrame", e.target.value)}
          className={`${fieldClass} cursor-pointer`}
        >
          <option value="rect">{isZh ? "矩形" : "Rectangle"}</option>
          <option value="rounded">{isZh ? "圓角" : "Rounded"}</option>
          <option value="circle">{isZh ? "圓形" : "Circle"}</option>
          <option value="circle-border">{isZh ? "圓框" : "Circle border"}</option>
        </select>
      </label>
    </div>
  );
}
