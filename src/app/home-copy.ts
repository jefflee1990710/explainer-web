import { commerceTemplates } from '@/service/canvas/commerce/catalog';
import type { BlogLocale } from '@/model/blog-post';

export type HomeLanguage = { lang: BlogLocale };

// Keep editorial choices stable even when newer canvases enter the Plaza feed.
export const featuredWorkflows = [
  { id: '6b2bb7316e471e70788eb2fd', en: 'Voice & talking heads', 'zh-Hant': '配音與真人口播', 'zh-Hans': '配音与真人口播' },
  { id: '6b244cf2bb7b9aa6f295240f', en: 'Cinematic short films', 'zh-Hant': '多鏡頭劇情短片', 'zh-Hans': '多镜头剧情短片' },
  { id: '6b21990dd4b0c83b800cde1f', en: 'Watercolor cartoons', 'zh-Hant': '水彩卡通故事', 'zh-Hans': '水彩卡通故事' },
  { id: '6b2dab31d604831616acffc6', en: 'Anime action scenes', 'zh-Hant': '動漫動作場面', 'zh-Hans': '动漫动作场面' },
  { ...commerceTemplates[1], en: 'Fashion lookbooks', 'zh-Hant': '時裝街拍系列', 'zh-Hans': '时装街拍系列' },
  { ...commerceTemplates[4], en: 'Product campaigns', 'zh-Hant': '香水品牌廣告', 'zh-Hans': '香水品牌广告' },
];

export const homeCopy = {
  en: {
    team: 'Canvas collaboration', title: 'One project, room for the whole team.',
    nodes: 'Connect the pieces', nodeText: 'Each node does one job. Connect a script to a voice, then pair the audio with a portrait to create a talking head.',
    together: 'Edit side by side', teamText: 'Invite a teammate to the same Canvas. See their cursor and work on the script together while you choose a voice.',
    reuse: 'Make the next version', reuseText: 'Keep the portrait and swap the script or voice. Run the changed steps to make another version without rebuilding the workflow.',
    audio: 'Voiceover', photo: 'Portrait', video: 'Talking head', launch: 'Try the talking head workflow',
    plaza: 'What will you make?', description: 'Pick a finished example, copy the Canvas and replace the inputs with your own.', browse: 'Explore Canvas Plaza',
    latest: 'Latest Canvas tutorials', blog: 'Browse all posts', end: 'Start with your own idea.', open: 'Open Canvas',
  },
  'zh-Hant': {
    team: 'Canvas 即時協作', title: '同一個畫布，團隊一起創作。',
    nodes: '把節點接起來', nodeText: '每個節點只做一件事。將講稿接到配音，再把聲音和人物相片接到口播節點，就能製作對嘴短片。',
    together: '一起改稿，毋須傳檔', teamText: '邀請隊友加入同一個 Canvas，看見彼此的游標。你挑選聲音，隊友調整對白，也可以一起編輯同一份講稿。',
    reuse: '保留流程，換個版本', reuseText: '沿用同一張人物相片，換一段講稿或另一把聲音，重新執行受影響的步驟，毋須從頭再做。',
    audio: '配音', photo: '人物相片', video: '真人口播', launch: '試用口播工作流程',
    plaza: '你想用 Canvas 做甚麼？', description: '先看成品，複製喜歡的畫布，再換上自己的素材。', browse: '探索 Canvas Plaza',
    latest: '最新 Canvas 教學', blog: '瀏覽全部文章', end: '由你的想法開始。', open: '開啟 Canvas',
  },
  'zh-Hans': {
    team: 'Canvas 实时协作', title: '同一个画布，团队一起创作。',
    nodes: '连接创作节点', nodeText: '每个节点只做一件事。把讲稿接到配音，再把声音和人物照片接到口播节点，就能制作对口型视频。',
    together: '一起改稿，不用传文件', teamText: '邀请队友加入同一个 Canvas，看到彼此的光标。你挑选声音，队友调整对白，也可以一起编辑同一份讲稿。',
    reuse: '保留流程，换个版本', reuseText: '沿用同一张人物照片，换一段讲稿或另一个声音，重新运行受影响的步骤，无需从头再做。',
    audio: '配音', photo: '人物照片', video: '真人口播', launch: '试用口播工作流',
    plaza: '你想用 Canvas 做什么？', description: '先看成品，复制喜欢的画布，再换上自己的素材。', browse: '探索 Canvas Plaza',
    latest: '最新 Canvas 教程', blog: '浏览全部文章', end: '从你的想法开始。', open: '打开 Canvas',
  },
};
