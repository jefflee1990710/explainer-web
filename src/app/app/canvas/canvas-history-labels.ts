import type { CanvasHistorySource } from '@/model/canvas-history';

const sources: Record<CanvasHistorySource, [string, string]> = {
 manual: ['手動編輯', 'Manual edit'], assistant: ['AI 助手', 'AI assistant'], collaboration: ['協作編輯', 'Collaborative edit'],
 generation: ['生成結果', 'Generated result'], baseline: ['初始版本', 'Initial version'], restore: ['套用版本', 'Restored version'],
};
export function historySourceLabel(source: CanvasHistorySource, isZh: boolean): string {
 return sources[source]?.[isZh ? 0 : 1] ?? source;
}
const fields: Record<string, [string, string]> = {
 title:['畫布名稱','Canvas title'], label:['名稱','Name'], type:['類型','Type'], position:['位置','Position'], x:['水平位置','Horizontal position'], y:['垂直位置','Vertical position'],
 mediaKind:['媒體類型','Media type'], mediaUrl:['媒體','Media'], fileName:['檔案名稱','File name'], characterId:['角色','Character'], text:['文字','Text'], modelId:['模型','Model'], presetId:['預設','Preset'], prompt:['提示詞','Prompt'], negativePrompt:['負面提示詞','Negative prompt'], aspectRatio:['畫面比例','Aspect ratio'], resolution:['解像度','Resolution'], durationSeconds:['時長','Duration'], seed:['隨機種子','Seed'], outputUrl:['生成媒體','Generated media'], outputKind:['輸出類型','Output type'], color:['顏色','Color'], nodeIds:['群組節點','Group nodes'], source:['起點','Source'], target:['終點','Target'], sourceHandle:['輸出連接點','Output port'], targetHandle:['輸入連接點','Input port'], edgeOrder:['連線次序','Connection order'],
};
export function historyFieldLabel(path:string,isZh:boolean):string {
 const parts=path.split('.');
 const entity=parts[0]==='nodes' ? (isZh?'節點':'Node') : parts[0]==='edges' ? (isZh?'連線':'Connection') : parts[0]==='groups' ? (isZh?'群組':'Group') : '';
 const label=parts.includes('toolParams') ? (isZh?'工具參數':'Tool parameters') : parts.includes('settings') ? (isZh?'變數設定':'Variable settings') : fields[parts.at(-1)!]?.[isZh?0:1] ?? (isZh?'內容':'Content');
 return entity ? `${entity} · ${label}` : label;
}
