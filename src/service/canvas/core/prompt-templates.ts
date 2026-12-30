import type { CanvasModelSpec } from '@/model/canvas-model';
import { OPENROUTER_ACCOUNT_VIDEO_MODELS } from '@/service/openrouter/account-media-models';

export function supportsAvatarTemplates(model?: string) {
  return !!model?.startsWith('heygen/') && OPENROUTER_ACCOUNT_VIDEO_MODELS.some(m => m.id === model && m.avatar);
}

export function isHeyGenAvatarModel(spec?: CanvasModelSpec) {
  return spec?.provider === 'openrouter' && supportsAvatarTemplates(spec.providerModelId);
}

export type TemplateKind = 'avatar' | 'image' | 'video' | 'text';
export function templateKind(spec?: CanvasModelSpec): TemplateKind | undefined {
  if (!spec?.inputs.some(port => port.id === 'prompt') || /upscale/i.test(spec.id)) return;
  // Motion templates live on the Talking Head pipeline, not raw HeyGen avatar nodes.
  if (spec.id === 'scro:talking-head-clip') return 'avatar';
  if (isHeyGenAvatarModel(spec)) return;
  const { category } = spec;
  if (category === 'image' || category === 'video' || category === 'text') return category;
}

export function combinePrompt(text: string, prompt: string, mode: 'append' | 'replace') {
  if (mode === 'replace' || !text) return prompt;
  if (text === prompt || text.endsWith(`\n\n${prompt}`)) return text;
  return `${text}\n\n${prompt}`;
}

export const templates = {
  avatar: [
    { en: 'Presentation', zh: '主持', items: [
      { key: 'still', zh: '定鏡講解', en: 'Static Presenter',
        prompt: 'Stay in place and face the camera. Keep a steady medium shot. Blink naturally and nod gently to emphasize key points.' },
      { key: 'walk', zh: '邊行邊講', en: 'Walk & Talk',
        prompt: 'Walk slowly toward the camera while speaking, starting on the first frame. Take continuous, visible alternating steps with natural weight shifts and relaxed arm swings. Maintain eye contact. The camera tracks backward at walking speed, keeping the full body in frame. Show the background moving past with natural parallax. Keep moving forward throughout the shot without stopping or walking in place.' },
      { key: 'turn', zh: '左右轉頭', en: 'Head Turns',
        prompt: 'Start facing forward. Turn slightly to the left, return to center, then turn slightly to the right. Pause briefly at each angle while speaking.' },
      { key: 'natural', zh: '自然對話', en: 'Natural Conversation', prompt: 'Relax your shoulders, tilt your head slightly as you speak and smile briefly between thoughts. Keep comfortable eye contact.' },
      { key: 'hands', zh: '豐富手勢', en: 'Expressive Hands', prompt: 'Emphasize key phrases with alternating open hands at chest level. Let your hands settle between gestures and keep your face visible.' },
      { key: 'pro', zh: '專業主持', en: 'Professional Presenter', prompt: 'Maintain upright posture, confident eye contact and a calm expression. Use measured open-palm gestures and small nods.' },
      { key: 'news', zh: '新聞主播', en: 'News Anchor', prompt: 'Look directly into the lens with a neutral expression. Keep your shoulders still and mark transitions with a slight chin dip.' },
      { key: 'product', zh: '產品推介', en: 'Product Showcase', prompt: 'Briefly turn your gaze and open one palm toward the empty space beside you. Return to the lens with a friendly smile.' },
      { key: 'training', zh: '企業培訓', en: 'Corporate Training', prompt: 'Demonstrate each step with one gentle hand movement. Pause and nod between points, keeping a steady teaching posture.' },
      { key: 'ceo', zh: '創辦人演說', en: 'Confident CEO', prompt: 'Stand tall with a steady gaze. Lean in slightly for the main message, then settle back and finish with a confident nod.' },
    ] },
    { en: 'Social', zh: '社交媒體', items: [
      { key: 'hook', zh: '吸睛開場', en: 'Viral Hook', prompt: 'Begin with raised eyebrows and a small forward lean. Hold direct eye contact and emphasize the opening with one quick gesture.' },
      { key: 'ugc', zh: '真人分享', en: 'UGC Creator', prompt: 'Relax as if sharing a discovery with a friend. Use spontaneous smiles, subtle head tilts and casual hand gestures.' },
      { key: 'podcast', zh: '訪談對話', en: 'Podcast Interview', prompt: 'Look just off camera toward an interviewer. Nod thoughtfully and shift your gaze slightly as you reflect.' },
      { key: 'story', zh: '情感故事', en: 'Emotional Storytelling', prompt: 'Start with a reflective downward glance. Slowly lift your gaze and soften into a warm smile at the conclusion.' },
      { key: 'sales', zh: '親切銷售', en: 'Friendly Sales Pitch', prompt: 'Use a welcoming smile, open hands and direct eye contact. End with a subtle inviting gesture toward the viewer.' },
    ] },
  ],
  image: [
    { en: 'Portrait', zh: '人像', items: [
      { key: 'portrait', zh: '虛擬人肖像', en: 'AI Avatar Portrait', prompt: 'Frame the presenter front-on from mid-torso up with relaxed shoulders, visible lips and clear eyes. Use soft natural light and a clean studio background.' },
      { key: 'headshot', zh: '專業形象照', en: 'Professional Headshot', prompt: 'Compose a polished head-and-shoulders portrait with a neutral backdrop, subtle catchlights and natural skin texture.' },
      { key: 'creator', zh: '生活風格創作者', en: 'UGC Creator', prompt: 'Create a candid phone-camera portrait in a lived-in room with soft window light and relaxed posture.' },
      { key: 'host', zh: '訪談主持人', en: 'Podcast Host', prompt: 'Show the host in a warm recording studio, three-quarter view, with a microphone below the chin and the face unobstructed.' },
      { key: 'sheet', zh: '角色設定圖', en: 'Character Sheet', prompt: 'Arrange matching front, side and back views of the same character on a neutral sheet. Preserve scale, wardrobe, proportions and colors.' },
    ] },
    { en: 'Product', zh: '商品', items: [
      { key: 'white', zh: '電商白底圖', en: 'White Background', prompt: 'Center the entire product on seamless pure white with a faint contact shadow. Preserve packaging, proportions and markings.' },
      { key: 'luxury', zh: '高級產品攝影', en: 'Luxury Product Photography', prompt: 'Stage the product on dark stone with a precise rim light, soft reflections and uncluttered negative space. Keep the label legible.' },
      { key: 'lifestyle', zh: '生活情境產品照', en: 'Lifestyle Product Shot', prompt: 'Show the product in everyday use with believable scale, tactile surfaces and soft morning light.' },
      { key: 'banner', zh: '產品主視覺', en: 'Product Hero Banner', prompt: 'Place the product on the right third against a smooth tonal gradient. Leave clean negative space on the left for later copy.' },
      { key: 'food', zh: '美食攝影', en: 'Food Photography', prompt: 'Photograph the dish from a 45-degree angle in soft side light. Show fresh texture, natural color and restrained table styling.' },
    ] },
    { en: 'Illustration', zh: '創意視覺', items: [
      { key: 'cinema', zh: '電影寫實', en: 'Cinematic Realism', prompt: 'Compose a photorealistic cinematic still with motivated side lighting, foreground depth and restrained film grain.' },
      { key: 'cartoon', zh: '立體卡通', en: '3D Cartoon', prompt: 'Render rounded original characters with expressive silhouettes, softly textured materials and warm indirect light.' },
      { key: 'vector', zh: '扁平插畫', en: 'Flat Vector Illustration', prompt: 'Simplify the subject into crisp geometric shapes, flat color blocks and a limited high-contrast palette.' },
      { key: 'doodle', zh: '白板手繪', en: 'Whiteboard Doodle', prompt: 'Explain the subject in one clear black marker drawing on white. Use a single accent color and simple directional arrows.' },
      { key: 'iso', zh: '等距插畫', en: 'Isometric Illustration', prompt: 'Build a clean isometric miniature with parallel edges, distinct functional zones and soft contact shadows.' },
    ] },
  ],
  video: [
    { en: 'Camera', zh: '運鏡', items: [
      { key: 'locked', zh: '固定鏡頭', en: 'Static Camera', prompt: 'Lock the camera on a tripod. Keep framing and focus constant while the subject moves naturally.' },
      { key: 'push', zh: '慢慢推近', en: 'Slow Push In', prompt: 'Dolly slowly toward the main subject, moving from a medium view to a closer framing with gentle foreground parallax. Keep the subject in focus.' },
      { key: 'pull', zh: '慢慢拉遠', en: 'Slow Pull Out', prompt: 'Begin close and smoothly move backward to reveal the surrounding space. Keep the subject centered throughout.' },
      { key: 'left', zh: '向左搖鏡', en: 'Pan Left', prompt: 'Pan smoothly left from a fixed position, revealing the scene at constant speed before gently settling.' },
      { key: 'right', zh: '向右搖鏡', en: 'Pan Right', prompt: 'Pan smoothly right from a fixed position, revealing the scene at constant speed before gently settling.' },
      { key: 'up', zh: '向上搖鏡', en: 'Tilt Up', prompt: 'Tilt from the lower details upward to reveal the full height of the subject. Keep the camera position fixed.' },
      { key: 'down', zh: '向下搖鏡', en: 'Tilt Down', prompt: 'Tilt gently downward from the upper frame to reveal the detail below. Settle into a steady final composition.' },
      { key: 'orbit', zh: '環繞鏡頭', en: 'Orbit Shot', prompt: 'Move in a shallow clockwise arc around the subject at constant height and distance. Keep the subject centered as the background shifts.' },
      { key: 'track', zh: '跟隨拍攝', en: 'Tracking Shot', prompt: 'Track beside the moving subject at matching speed. Maintain a constant distance and leave space ahead of the movement.' },
      { key: 'drone', zh: '航拍飛越', en: 'Drone Flyover', prompt: 'Glide forward above the landscape, gradually rising to reveal the horizon in one smooth aerial shot.' },
    ] },
    { en: 'Motion', zh: '動作與廣告', items: [
      { key: 'subtle', zh: '自然微動', en: 'Subtle Living Motion', prompt: 'Keep the composition stable. Animate only small natural movements such as breathing, blinking or a faint breeze where appropriate.' },
      { key: 'approach', zh: '走向鏡頭', en: 'Walking Toward Camera', prompt: 'Have the subject walk naturally toward the stationary camera with even steps, believable weight shifts and relaxed arms.' },
      { key: 'loop', zh: '無縫循環', en: 'Seamless Loop', prompt: 'Use a gentle repeating motion. Return to the initial position, lighting and movement phase at the end for a seamless loop.' },
      { key: 'reveal', zh: '產品揭幕', en: 'Product Reveal', prompt: 'Begin with a product silhouette. Sweep soft light across its surface to reveal the details and hold on a clear hero view.' },
      { key: 'spin', zh: '產品旋轉', en: 'Product Rotation', prompt: 'Turn the product slowly on a turntable against a stable background. Preserve shape and markings. Keep the camera fixed.' },
    ] },
  ],
  text: [
    { en: 'Writing', zh: '文案', items: [
      { key: 'short', zh: '短影片腳本', en: 'Viral Short Script', prompt: 'Write a short spoken script about the supplied topic. Open with a specific curiosity gap, give three concise insights and close with a clear payoff. Output narration only.' },
      { key: 'explain', zh: '解說腳本', en: 'Explainer Script', prompt: 'Explain the supplied subject to a beginner using one everyday example, three connected steps and a concise takeaway. Output spoken narration only.' },
      { key: 'talking', zh: '虛擬人口播稿', en: 'Talking Head Script', prompt: 'Turn the brief into natural first-person speech for a presenter. Use short sentences and smooth transitions. Return only words to be spoken, without stage directions.' },
      { key: 'ad', zh: '真人分享廣告稿', en: 'UGC Ad Script', prompt: 'Write a conversational short ad showing a problem, a product demonstration and a natural invitation. Use only supplied claims and never invent a testimonial.' },
      { key: 'sell', zh: '銷售文案', en: 'Product Sales Script', prompt: 'Write a sales pitch linking each verified product feature to a customer benefit. End with one clear next step.' },
      { key: 'hooks', zh: '吸睛開場', en: 'Hook Generator', prompt: 'Suggest five distinct opening lines for the supplied topic. Create curiosity with specific details without exaggerating claims.' },
    ] },
    { en: 'Production', zh: '製作', items: [
      { key: 'stillprompt', zh: '圖片提示詞', en: 'Image Prompt Generator', prompt: 'Convert the brief into one English image prompt describing a single frozen instant, subject, composition, light, materials and setting. Output only the prompt.' },
      { key: 'shotprompt', zh: '影片提示詞', en: 'Video Prompt Generator', prompt: 'Write one English video prompt with an opening composition, ordered subject action, camera movement and final framing. Preserve exact dialogue in its original language.' },
      { key: 'board', zh: '分鏡', en: 'Storyboard Generator', prompt: 'Break the supplied script into sequential shots. For each, specify timing, framing, visible action and verbatim narration. Preserve continuity and total duration.' },
    ] },
    { en: 'Editing', zh: '編輯', items: [
      { key: 'rewrite', zh: '改寫文案', en: 'Script Rewrite', prompt: 'Rewrite the supplied text for clear spoken delivery. Preserve meaning, names, numbers and language. Return the revised script only.' },
      { key: 'summary', zh: '內容摘要', en: 'Summarize Content', prompt: 'Summarize the main point, key evidence and limitations of the supplied material. Preserve dates, quantities and uncertainty.' },
      { key: 'yue', zh: '香港廣東話口語化', en: 'Cantonese Localization', prompt: 'Rewrite the supplied content in natural spoken Hong Kong Cantonese using Traditional Chinese. Preserve facts, tone and names. Output only the voiceover script.' },
    ] },
  ],
};
