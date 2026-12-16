import { buildVideoCodecArgs } from '@/service/ffmpeg/video-encoder';
import { layoutIssue, layoutSize } from '../catalog/ffmpeg-layout-model';
import type { CanvasFfmpegLocalInputs } from './ffmpeg-ops';

export function buildLayoutArgs(
  modelId: string, snapshot: Record<string, unknown>, local: CanvasFfmpegLocalInputs, outputFile: string,
): string[] | null {
  if (modelId !== 'ffmpeg:layout') return null;
  const p: Record<string, unknown> = { ...snapshot, ...(snapshot.toolParams as Record<string, unknown>) };
  const count = local.videoFiles.length;
  const issue = layoutIssue(p, count);
  if (issue) throw new Error(issue);
  const mode = p.ffmpegLayout ?? 'side-by-side';
  const pip = mode === 'pip';
  const { width, height } = layoutSize(p.ffmpegAspect);
  const scale = Number(p.ffmpegPipScale ?? 0.3);
  const corner = String(p.ffmpegPipCorner ?? 'bottom-right');
  const args = ['-y', ...local.videoFiles.flatMap(file => ['-i', file])];
  const filters: string[] = [];
  const tracks: string[] = [];
  // The first tile supplies the black canvas and clock, so there is no infinite color source.
  local.videoFiles.forEach((_, i) => {
    const w = pip ? (i ? 2 * Math.round(width * scale / 2) : width) : mode === 'stacked' ? width : width / 2;
    const h = pip ? (i ? 2 * Math.round(height * scale / 2) : height) : mode === 'side-by-side' ? height : height / 2;
    const fit = p.ffmpegLayoutFit === 'contain'
      ? `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`
      : `scale=${w}:${h}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=${w}:${h}`;
    const tile = `[${i}:v:0]setpts=PTS-STARTPTS,fps=30,${fit},setsar=1,format=yuv420p`;
    if (!i) filters.push(`${tile},pad=${width}:${height}:0:0[v0]`);
    else {
      const x = pip ? (corner.endsWith('left') ? 16 : width - w - 16) : (i * w) % width;
      const y = pip ? (corner.startsWith('top') ? 16 : height - h - 16) : Math.floor(i * w / width) * h;
      filters.push(`${tile}[tile${i}]`, `[v${i-1}][tile${i}]overlay=${x}:${y}:shortest=1[v${i}]`);
    }
    if (local.hasAudioByVideo[i] && (p.ffmpegLayoutAudio === 'mix' || (!i && p.ffmpegLayoutAudio !== 'mute'))) {
      filters.push(`[${i}:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
      tracks.push(`[a${i}]`);
    }
  });
  // Bound silence explicitly: unbounded apad can stall -shortest with buffered video encoders.
  if (tracks.length) {
    const duration = Math.min(...local.videoFiles.map((_, i) => local.durationsSec?.[i] ?? 0));
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('Layout requires positive video durations for audio.');
    const mix = tracks.length > 1 ? `amix=inputs=${tracks.length}:dropout_transition=0,` : '';
    filters.push(`${tracks.join('')}${mix}apad=whole_dur=${duration},atrim=duration=${duration}[aout]`);
  }
  args.push('-filter_complex', filters.join(';'), '-map', `[v${count-1}]`, ...buildVideoCodecArgs({ pixFmt: 'yuv420p' }));
  if (tracks.length) args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-shortest');
  else args.push('-an');
  return [...args, '-movflags', '+faststart', outputFile];
}
