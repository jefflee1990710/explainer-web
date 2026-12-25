import type { CanvasModelSpec } from '@/model/canvas-model';

export const imageRoles = ['background', 'character', 'object', 'style'] as const;
type Role = typeof imageRoles[number];

export function supportsImageRoles(spec?: CanvasModelSpec) {
  return spec?.category === 'image' && ['google', 'openrouter', 'minimax', 'argolink'].includes(spec.provider)
    && spec.inputs.some(port => port.id === 'refImages');
}

export function validImageRoles(value: unknown): value is Record<string, Role> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const roles = Object.values(value);
  return roles.every(role => imageRoles.includes(role)) && roles.filter(role => role === 'background').length <= 1;
}

// Bind by source, then number only the images actually sent to the provider.
export function imageRoleInstructions(value: unknown, sources: string[]) {
  if (!validImageRoles(value)) return { error: 'Choose valid reference roles with at most one background.' };
  if (Object.keys(value).some(id => !sources.includes(id))) {
    return { error: 'A reference was disconnected. Reconnect it or reset the image roles.' };
  }
  const lines: string[] = [];
  sources.forEach((id, index) => {
    const ref = `Input image ${index + 1}`;
    switch (value[id]) {
      case 'background':
        lines.push(`BACKGROUND LOCK: Edit ${ref} as the base photograph, not inspiration. Preserve its camera position, perspective, layout, furniture, windows, exterior view, textures and lighting. Integrate the requested subjects and objects with matching scale and shadows. Keep the rest unchanged. Do not replace or redesign the location.`);
        break;
      case 'character': lines.push(`${ref}: match the character identity, face and hair, not the setting.`); break;
      case 'object': lines.push(`${ref}: match the object only, not its surroundings.`); break;
      case 'style': lines.push(`${ref}: use only the visual style, not its subjects or layout.`); break;
    }
  });
  return { text: lines.join('\n') };
}
