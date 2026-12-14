import type { CanvasAgentMessageDto } from '@/model/canvas-agent';

// Historical storyboard only. No scene link implies completion or approval.
export function CanvasAgentPlanPreview({ plan, isZh }: { plan: NonNullable<CanvasAgentMessageDto['planPreview']>; isZh: boolean }) {
  const { scenes, goal, durationSec, aspectRatio } = plan;
  const name = isZh ? { image: '圖片', video: '影片', reel: '短片', edit: '剪輯' }[goal] : goal;
  return <details className="w-full rounded-xl border border-white/10 bg-white/5 p-3 text-xs leading-5 text-white/80">
    <summary className="cursor-pointer font-semibold text-[#c6f24b]">
      {isZh ? '創作計畫預覽' : 'Creative plan preview'} · {name} · {scenes.length} {isZh ? '幕' : 'scenes'}
      {durationSec && ` · ${durationSec}s`}{aspectRatio && ` · ${aspectRatio}`}
    </summary>
    <ol className="mt-2 max-h-72 divide-y divide-white/10 overflow-y-auto break-words">
      {scenes.map((scene, index) => <li key={index} className="py-2">
        <strong>{index + 1}. {scene.durationSec && `${scene.durationSec}s · `}{scene.purpose}</strong>
        <p>{scene.visualDescription}</p>
        {scene.spokenLine && <p className="text-white/65">“{scene.spokenLine}”</p>}
        {scene.onScreenText && <p>{isZh ? '畫面文字' : 'On screen'} · {scene.onScreenText}</p>}
        {scene.transition && <p>{isZh ? '轉場' : 'Transition'} · {scene.transition}</p>}
      </li>)}
    </ol>
  </details>;
}
