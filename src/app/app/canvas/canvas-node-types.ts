import { CharacterNodeCard } from './nodes/character-node-card';
import { MediaNodeCard } from './nodes/media-node-card';
import { ModelNodeCard } from './nodes/model-node-card';
import { PromptNodeCard } from './nodes/prompt-node-card';
import { SettingsNodeCard } from './nodes/settings-node-card';
import { GROUP_FRAME_TYPE } from './groups/group-frames';
import { GroupFrameNodeCard } from './groups/group-frame-node';
import { withPlanLock } from './nodes/director-plan-lock';

export const CANVAS_NODE_TYPES = {
  prompt: withPlanLock(PromptNodeCard),
  media: withPlanLock(MediaNodeCard),
  character: withPlanLock(CharacterNodeCard),
  model: withPlanLock(ModelNodeCard),
  settings: withPlanLock(SettingsNodeCard),
  [GROUP_FRAME_TYPE]: GroupFrameNodeCard,
} as const;
