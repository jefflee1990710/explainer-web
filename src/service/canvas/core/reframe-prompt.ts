export type ReframeRole = 'view' | 'original' | 'character' | 'outfit';

// Number the final provider array, not the graph's incoming edge positions.
export function buildReframePrompt(roles: readonly ReframeRole[], userPrompt: string) {
  const identity = '控制臉型、五官、髮型、服裝、配飾和身體比例';
  const instructions = {
    view: '以新機位參考圖為主要構圖和動作依據，鎖定機位與景別，嚴格保持人物身體姿態、四肢方向、鏡頭高度、透視關係以及主體在畫面中的位置。',
    original: '原圖只補充未被文字覆寫的場景細節和材質，不得恢復舊機位。' +
      (roles.includes('character') ? '' : `沿用原圖既有人物身份，以原圖${identity}。`),
    character: `以人物資產圖${identity}。`,
    outfit: '以此圖指定的服裝設計和配飾為準，優先於其他圖片的服飾。',
  };
  return [
    ...roles.map((role, i) => `圖 ${i + 1}：${instructions[role]}`),
    '重新生成完整畫面，預設寫實。修復深度拉伸產生的空白、破損邊緣和重複紋理，使人物與地面接觸自然，背景結構連續，光影方向統一。',
    userPrompt.trim() && `環境、光影與質感偏好：${JSON.stringify(userPrompt.trim())}。`,
    '文字僅控制環境、光影與質感，不得改變機位、構圖或人物動作，不得將中景改為全身，不得增加其他人物，無人場景不得加人，不得改變人物的服裝設計和主要配飾。',
  ].filter(Boolean).join('\n');
}
