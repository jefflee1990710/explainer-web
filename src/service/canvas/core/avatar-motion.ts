export const avatarLevels = (model: string) => model === 'heygen/avatar-iv'
  ? ['low', 'medium', 'high'] as const : ['less', 'default'] as const;

export type AvatarLevel = ReturnType<typeof avatarLevels>[number];

export function avatarLevel(model: string, template: unknown, manual?: unknown): AvatarLevel | undefined {
  const selected = avatarLevels(model).find(value => value === manual);
  if (selected || !template) return selected;
  const calm = template === 'still' || template === 'news';
  if (model !== 'heygen/avatar-iv') return calm ? 'less' : 'default';
  if (calm) return 'low';
  return template === 'walk' || template === 'hands' || template === 'hook' ? 'high' : 'medium';
}
