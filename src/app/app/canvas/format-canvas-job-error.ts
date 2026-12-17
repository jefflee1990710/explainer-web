import { displayModelText } from '@/service/canvas/core/model-display';

// Translate the missing frame output at display time so saved failures benefit too.
export function formatCanvasJobError(modelId: string | undefined, message: string | undefined, isZh: boolean) {
  if (modelId !== "ffmpeg:frame-grab" || !message || !/\bENOENT\b.*[/\\]output\.jpg['"]?\s*$/i.test(message)) return message && displayModelText(message);
  return isZh
    ? "無法擷取影格。請選擇影片結束前較早的時間點，再試一次。"
    : "No frame was captured. Choose an earlier time before the end of the video and try again.";
}
