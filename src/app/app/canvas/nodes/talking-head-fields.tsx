'use client';

import { PromptTemplatePicker } from './prompt-template-picker';
import { talkingHeadMotionPrompt } from '@/service/canvas/core/talking-head-clip';

// Motion template for the fused Talking Head node. Transcript stays in the prompt field.
export function TalkingHeadFields({
  isZh, disabled, template, onTemplate,
}: {
  isZh: boolean;
  disabled: boolean;
  template: unknown;
  onTemplate: (key: string) => void;
}) {
  return (
    <div className="space-y-1">
      <PromptTemplatePicker
        kind="avatar"
        isZh={isZh}
        disabled={disabled}
        text={typeof template === 'string' ? talkingHeadMotionPrompt(template) : ''}
        wired={false}
        preset={template}
        onApply={(_prompt, key) => onTemplate(key)}
      />
      {template === 'walk' && (
        <p className="text-xs text-white/80">
          {isZh ? 'Walk & Talk 會先畫全身首幀，雙腳與地面需清楚可見。' : 'Walk & Talk draws a full-body first frame with visible feet and floor space.'}
        </p>
      )}
    </div>
  );
}
