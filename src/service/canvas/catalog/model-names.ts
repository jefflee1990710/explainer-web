// Localized display names for Scro Tool and FFmpeg canvas nodes. The catalog keeps
// one English `name` (also used by the canvas agent); the UI shows these per locale.
// OpenRouter model names are product names and stay as-is in every language.

import type { CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import type { LocaleId } from "@/util/i18n/locales";

type LocalizedName = Partial<Record<LocaleId, string>>;

export const CANVAS_MODEL_LOCAL_NAMES: Record<string, LocalizedName> = {
  "scro:svg-image": { "zh-Hant": "SVG 圖像", "zh-Hans": "SVG 图像", ja: "SVG 画像", ko: "SVG 이미지" },
  "scro:svg-animation": { "zh-Hant": "SVG 動畫", "zh-Hans": "SVG 动画", ja: "SVG アニメーション", ko: "SVG 애니메이션" },
  "scro:kinetic-text": { "zh-Hant": "動態文字", "zh-Hans": "动态文字", ja: "テキストアニメーション", ko: "텍스트 애니메이션" },
  "scro:animated-chart": { "zh-Hant": "動態圖表", "zh-Hans": "动态图表", ja: "グラフアニメーション", ko: "차트 애니메이션" },
  "scro:ui-animation": { "zh-Hant": "介面動畫", "zh-Hans": "界面动画", ja: "UI アニメーション", ko: "UI 애니메이션" },
  "scro:svg-refine": { "zh-Hant": "SVG 精修", "zh-Hans": "SVG 精修", ja: "SVG の調整", ko: "SVG 다듬기" },
  "google:lyria-4": {
    "zh-Hant": "Lyria 4 音樂生成",
    "zh-Hans": "Lyria 4 音乐生成",
    ja: "Lyria 4 音楽生成",
    ko: "Lyria 4 음악 생성",
  },
  "google:lyria-3.5": {
    "zh-Hant": "Lyria 3.5 音樂生成",
    "zh-Hans": "Lyria 3.5 音乐生成",
    ja: "Lyria 3.5 音楽生成",
    ko: "Lyria 3.5 음악 생성",
  },
  "google:lyria-3-clip-preview": {
    "zh-Hant": "Lyria 3 音樂片段預覽",
    "zh-Hans": "Lyria 3 音乐短片预览",
    ja: "Lyria 3 音楽クリッププレビュー",
    ko: "Lyria 3 음악 클립 미리보기",
  },
  "argolink:seed-audio-1.0": {
    "zh-Hant": "Seed Audio 1.0 音訊生成",
    "zh-Hans": "Seed Audio 1.0 音频生成",
    ja: "Seed Audio 1.0 音声生成",
    ko: "Seed Audio 1.0 오디오 생성",
  },
  "google:gemini-3.8-flash": {
    "zh-Hant": "Gemini 3.8 Flash",
    "zh-Hans": "Gemini 3.8 Flash",
  },
  "google:gemini-4-argon": {
    "zh-Hant": "Gemini 4 Argon",
    "zh-Hans": "Gemini 4 Argon",
  },
  "argolink:claude-sonnet-5-5": {
    "zh-Hant": "Claude Sonnet 5.5",
    "zh-Hans": "Claude Sonnet 5.5",
  },
  "google:gemini-4-carbon": {
    "zh-Hant": "Gemini 4 Carbon",
    "zh-Hans": "Gemini 4 Carbon",
  },
  "google:gemini-4-neon": {
    "zh-Hant": "Gemini 4 Neon",
    "zh-Hans": "Gemini 4 Neon",
  },
  "google:gemini-4-hydrogen": {
    "zh-Hant": "Gemini 4 Hydrogen",
    "zh-Hans": "Gemini 4 Hydrogen",
  },
  "google:gemini-3.6-flash": {
    "zh-Hant": "Gemini 3.6 Flash",
    "zh-Hans": "Gemini 3.6 Flash",
  },
  "google:gemini-3.5-flash-lite": {
    "zh-Hant": "Gemini 3.5 Flash-Lite",
    "zh-Hans": "Gemini 3.5 Flash-Lite",
  },
  "google:gemini-3.1-flash-lite": {
    "zh-Hant": "Gemini 3.1 Flash-Lite",
    "zh-Hans": "Gemini 3.1 Flash-Lite",
  },
  "google:gemini-3-flash-preview": {
    "zh-Hant": "Gemini 3 Flash",
    "zh-Hans": "Gemini 3 Flash",
  },
  "argolink:claude-sonnet-5": {
    "zh-Hant": "Claude Sonnet 5",
    "zh-Hans": "Claude Sonnet 5",
  },
  "argolink:claude-haiku-5-5": {
    "zh-Hant": "Claude Haiku 5.5",
    "zh-Hans": "Claude Haiku 5.5",
  },
  "argolink:claude-opus-5-5": {
    "zh-Hant": "Claude Opus 5.5",
    "zh-Hans": "Claude Opus 5.5",
  },
  "argolink:claude-opus-5": {
    "zh-Hant": "Claude Opus 5",
    "zh-Hans": "Claude Opus 5",
  },
  "argolink:claude-opus-4-8": {
    "zh-Hant": "Claude Opus 4.8",
    "zh-Hans": "Claude Opus 4.8",
  },
  "argolink:claude-fable-5-2": {
    "zh-Hant": "Claude Fable 5.2",
    "zh-Hans": "Claude Fable 5.2",
  },
  "argolink:claude-fable-5-1": {
    "zh-Hant": "Claude Fable 5.1",
    "zh-Hans": "Claude Fable 5.1",
  },
  "argolink:claude-fable-5": {
    "zh-Hant": "Claude Fable 5",
    "zh-Hans": "Claude Fable 5",
  },
  "argolink:gpt-5.6-terra": {
    "zh-Hant": "GPT-5.6 Terra",
    "zh-Hans": "GPT-5.6 Terra",
  },
  "argolink:gpt-5.5": {
    "zh-Hant": "GPT-5.5",
    "zh-Hans": "GPT-5.5",
  },
  "argolink:gpt-6-astra": {
    "zh-Hant": "GPT-6 Astra",
    "zh-Hans": "GPT-6 Astra",
  },
  "argolink:gpt-6.3-astra": {
    "zh-Hant": "GPT-6.3 Astra",
    "zh-Hans": "GPT-6.3 Astra",
  },
  "argolink:gpt-6.2-astra": {
    "zh-Hant": "GPT-6.2 Astra",
    "zh-Hans": "GPT-6.2 Astra",
  },
  "argolink:gpt-6.2-sol": {
    "zh-Hant": "GPT-6.2 Sol",
    "zh-Hans": "GPT-6.2 Sol",
  },
  "argolink:gpt-6-sol": {
    "zh-Hant": "GPT-6 Sol",
    "zh-Hans": "GPT-6 Sol",
  },
  "argolink:gpt-6.1-sol": {
    "zh-Hant": "GPT-6.1 Sol",
    "zh-Hans": "GPT-6.1 Sol",
  },
  "argolink:gpt-6.1-terra": {
    "zh-Hant": "GPT-6.1 Terra",
    "zh-Hans": "GPT-6.1 Terra",
  },
  "argolink:gpt-5.6-sol": {
    "zh-Hant": "GPT-5.6 Sol",
    "zh-Hans": "GPT-5.6 Sol",
  },
  "scro:talking-head": {
    "zh-Hant": "口播導演",
    "zh-Hans": "口播导演",
    ja: "Talking Head Director",
    ko: "Talking Head Director",
  },
  "scro:pixel-explainer": {
    "zh-Hant": "8-bit 解說影片",
    "zh-Hans": "8-bit 解说视频",
    ja: "8ビット解説動画",
    ko: "8비트 설명 영상",
  },
  "scro:explainer-video": {
    "zh-Hant": "解說影片",
    "zh-Hans": "解说视频",
    ja: "解説動画",
    ko: "설명 영상",
  },
  "scro:explainer": {
    "zh-Hant": "Explainer 解說短片",
    "zh-Hans": "Explainer 解说短片",
    ja: "Explainer 解説動画",
    ko: "Explainer 설명 영상",
  },
  "scro:explainer-frame": {
    "zh-Hant": "Explainer 分鏡靜幀",
    "zh-Hans": "Explainer 分镜静帧",
    ja: "Explainer 絵コンテ静止画",
    ko: "Explainer 스토리보드 스틸",
  },
  "scro:director-frame": {
    "zh-Hant": "分鏡靜幀",
    "zh-Hans": "分镜静帧",
    ja: "絵コンテ静止画",
    ko: "스토리보드 스틸",
  },
  "scro:swap": {
    "zh-Hant": "換角導演",
    "zh-Hans": "换角导演",
    ja: "Scro Swap Director",
    ko: "Scro Swap Director",
  },
  "scro:teleport": {
    "zh-Hant": "換場導演",
    "zh-Hans": "换场导演",
    ja: "Teleport Director",
    ko: "Teleport Director",
  },
  "scro:swap-render": {
    "zh-Hant": "Scro Swap 換角渲染",
    "zh-Hans": "Scro Swap 换角渲染",
    ja: "Scro Swap 差し替えレンダー",
    ko: "Scro Swap 교체 렌더",
  },
  "scro:teleport-render": {
    "zh-Hant": "Teleport 換場渲染",
    "zh-Hans": "Teleport 换场渲染",
    ja: "Teleport 背景レンダー",
    ko: "Teleport 배경 렌더",
  },
  "scro:life": {
    "zh-Hant": "Life 生活照",
    "zh-Hans": "Life 生活照",
    ja: "Life ライフ写真",
    ko: "Life 라이프 사진",
  },
  'scro:scene-cutaway': {
    'zh-Hant': '45° 場景剖面圖',
    'zh-Hans': '45° 场景剖面图',
    ja: '45° シーン断面図',
    ko: '45° 장면 단면도',
  },
  "scro:poster": {
    "zh-Hant": "Poster 海報貼文",
    "zh-Hans": "Poster 海报贴文",
    ja: "Poster ポスター投稿",
    ko: "Poster 포스터 게시물",
  },
  "scro:character": {
    "zh-Hant": "角色",
    "zh-Hans": "角色",
    ja: "キャラクター",
    ko: "캐릭터",
  },
  "scro:depth-estimation": {
    "zh-Hant": "深度估算",
    "zh-Hans": "深度估算",
    ja: "深度推定",
    ko: "깊이 추정",
  },
  "scro:normal-estimation": {
    "zh-Hant": "法線圖估算",
    "zh-Hans": "法线图估算",
    ja: "法線マップ推定",
    ko: "법선 맵 추정",
  },
  "scro:depth-reframe": {
    "zh-Hant": "2.5D 重建與重新取景",
    "zh-Hans": "2.5D 重建与重新取景",
    ja: "2.5D 再構築と再構図",
    ko: "2.5D 재구성 및 구도 변경",
  },
  "scro:sketch-to-image": {
    "zh-Hant": "草圖生圖",
    "zh-Hans": "草图生图",
    ja: "スケッチから画像生成",
    ko: "스케치로 이미지 생성",
  },
  "scro:style-transfer": {
    "zh-Hant": "風格轉換",
    "zh-Hans": "风格转换",
    ja: "スタイル変換",
    ko: "스타일 변환",
  },
  "scro:talking-head-clip": {
    "zh-Hant": "口播 Talking Head",
    "zh-Hans": "口播 Talking Head",
    ja: "トーキングヘッド",
    ko: "토킹 헤드",
  },
  "scro:tts": {
    "zh-Hant": "ElevenLabs TTS 配音",
    "zh-Hans": "ElevenLabs TTS 配音",
    ja: "ElevenLabs TTS 音声合成",
    ko: "ElevenLabs TTS 음성 합성",
  },
  "ffmpeg:concat": {
    "zh-Hant": "FFmpeg 合併串接",
    "zh-Hans": "FFmpeg 合并串接",
    ja: "FFmpeg 動画結合",
    ko: "FFmpeg 영상 이어붙이기",
  },
  "ffmpeg:audio-mux": {
    "zh-Hant": "FFmpeg 音畫合成",
    "zh-Hans": "FFmpeg 音画合成",
    ja: "FFmpeg 音声合成",
    ko: "FFmpeg 오디오 합성",
  },
  "ffmpeg:trim-speed": {
    "zh-Hant": "FFmpeg 裁剪變速",
    "zh-Hans": "FFmpeg 裁剪变速",
    ja: "FFmpeg トリム・速度",
    ko: "FFmpeg 자르기·속도",
  },
  "ffmpeg:transform": {
    "zh-Hant": "FFmpeg 比例／調色",
    "zh-Hans": "FFmpeg 比例／调色",
    ja: "FFmpeg 比率・色調整",
    ko: "FFmpeg 비율·색보정",
  },
  "ffmpeg:extract-audio": {
    "zh-Hant": "FFmpeg 抽離音訊",
    "zh-Hans": "FFmpeg 提取音频",
    ja: "FFmpeg 音声抽出",
    ko: "FFmpeg 오디오 추출",
  },
  "ffmpeg:color-grade": {
    "zh-Hant": "FFmpeg 調色",
    "zh-Hans": "FFmpeg 调色",
    ja: "FFmpeg カラーグレード",
    ko: "FFmpeg 색보정",
  },
  "ffmpeg:smooth-silence": {
    "zh-Hant": "FFmpeg 靜音修剪",
    "zh-Hans": "FFmpeg 静音修剪",
    ja: "FFmpeg 無音カット",
    ko: "FFmpeg 무음 다듬기",
  },
  "scro:auto-captions": {
    "zh-Hant": "自動字幕",
    "zh-Hans": "自动字幕",
    ja: "自動字幕",
    ko: "자동 자막",
  },
  "scro:clean-speech": {
    "zh-Hant": "智慧去口誤",
    "zh-Hans": "智能去口误",
    ja: "言い直し自動カット",
    ko: "말실수 자동 컷",
  },
  "scro:smart-reframe": {
    "zh-Hant": "智慧直向構圖",
    "zh-Hans": "智能竖屏构图",
    ja: "スマートリフレーム",
    ko: "스마트 리프레임",
  },
  "scro:video-style-transfer": {
    "zh-Hant": "影片風格轉移",
    "zh-Hans": "视频风格迁移",
    ja: "動画スタイル変換",
    ko: "영상 스타일 변환",
  },
  "ffmpeg:keep-ranges": {
    "zh-Hant": "FFmpeg 保留／剪走區間",
    "zh-Hans": "FFmpeg 保留／剪掉区间",
    ja: "FFmpeg 区間キープ／カット",
    ko: "FFmpeg 구간 유지／삭제",
  },
  "ffmpeg:volume": {
    "zh-Hant": "FFmpeg 音量",
    "zh-Hans": "FFmpeg 音量",
    ja: "FFmpeg 音量",
    ko: "FFmpeg 음량",
  },
  "ffmpeg:audio-fade": {
    "zh-Hant": "FFmpeg 音訊淡化",
    "zh-Hans": "FFmpeg 音频淡化",
    ja: "FFmpeg 音声フェード",
    ko: "FFmpeg 오디오 페이드",
  },
  "ffmpeg:fade": {
    "zh-Hant": "FFmpeg 淡入淡出",
    "zh-Hans": "FFmpeg 淡入淡出",
    ja: "FFmpeg フェード",
    ko: "FFmpeg 페이드",
  },
  "ffmpeg:crop": {
    "zh-Hant": "FFmpeg 裁切",
    "zh-Hans": "FFmpeg 裁切",
    ja: "FFmpeg クロップ",
    ko: "FFmpeg 자르기",
  },
  "ffmpeg:rotate": {
    "zh-Hant": "FFmpeg 旋轉",
    "zh-Hans": "FFmpeg 旋转",
    ja: "FFmpeg 回転",
    ko: "FFmpeg 회전",
  },
  "ffmpeg:overlay": {
    "zh-Hant": "FFmpeg 疊加",
    "zh-Hans": "FFmpeg 叠加",
    ja: "FFmpeg オーバーレイ",
    ko: "FFmpeg 오버레이",
  },
  "ffmpeg:talking-head-pip": {
    "zh-Hant": "口播疊加",
    "zh-Hans": "口播叠加",
    ja: "トーキングヘッド重ね",
    ko: "토킹 헤드 오버레이",
  },
  "ffmpeg:image-to-video": {
    "zh-Hant": "FFmpeg 圖片轉影片",
    "zh-Hans": "FFmpeg 图片转视频",
    ja: "FFmpeg 画像から動画",
    ko: "FFmpeg 이미지를 영상으로",
  },
  "ffmpeg:frame-grab": {
    "zh-Hant": "FFmpeg 截圖",
    "zh-Hans": "FFmpeg 截图",
    ja: "FFmpeg フレーム抽出",
    ko: "FFmpeg 프레임 추출",
  },
  "ffmpeg:burn-subtitles": {
    "zh-Hant": "FFmpeg 燒錄字幕",
    "zh-Hans": "FFmpeg 烧录字幕",
    ja: "FFmpeg 字幕焼き込み",
    ko: "FFmpeg 자막 굽기",
  },
  "ffmpeg:split": { "zh-Hant": "FFmpeg 分割", "zh-Hans": "FFmpeg 分割", ja: "FFmpeg 分割", ko: "FFmpeg 분할" },
  "ffmpeg:text": { "zh-Hant": "FFmpeg 文字", "zh-Hans": "FFmpeg 文字", ja: "FFmpeg テキスト", ko: "FFmpeg 텍스트" },
  "ffmpeg:audio-mix": {
    "zh-Hant": "FFmpeg 背景音樂",
    "zh-Hans": "FFmpeg 背景音乐",
    ja: "FFmpeg BGM",
    ko: "FFmpeg 배경음악",
  },
  "ffmpeg:audio-trim": {
    "zh-Hant": "FFmpeg 音訊剪輯與音量",
    "zh-Hans": "FFmpeg 音频剪辑与音量",
    ja: "FFmpeg 音声トリム・音量",
    ko: "FFmpeg 오디오 자르기·음량",
  },
  "ffmpeg:audio-concat": {
    "zh-Hant": "FFmpeg 音訊合併",
    "zh-Hans": "FFmpeg 音频合并",
    ja: "FFmpeg 音声結合",
    ko: "FFmpeg 오디오 합치기",
  },
  "ffmpeg:motion": { "zh-Hant": "FFmpeg 運鏡與推近", "zh-Hans": "FFmpeg 运镜与推近", ja: "FFmpeg カメラ移動", ko: "FFmpeg 카메라 이동" },
  "ffmpeg:callout": { "zh-Hant": "FFmpeg 聚光與標示", "zh-Hans": "FFmpeg 聚光与标注", ja: "FFmpeg スポットライトと注釈", ko: "FFmpeg 강조 및 주석" },
  "ffmpeg:blur": { "zh-Hant": "FFmpeg 模糊與馬賽克", "zh-Hans": "FFmpeg 模糊与马赛克", ja: "FFmpeg ぼかしとモザイク", ko: "FFmpeg 흐림 및 모자이크" },
  "ffmpeg:audio-enhance": { "zh-Hant": "FFmpeg 人聲增強", "zh-Hans": "FFmpeg 人声增强", ja: "FFmpeg 音声強調", ko: "FFmpeg 음성 향상" },
  "ffmpeg:layout": { "zh-Hant": "FFmpeg 分割畫面", "zh-Hans": "FFmpeg 分屏布局", ja: "FFmpeg 画面分割", ko: "FFmpeg 화면 분할" },
  "ffmpeg:loop": { "zh-Hant": "FFmpeg 循環與往返播放", "zh-Hans": "FFmpeg 循环与往返播放", ja: "FFmpeg ループと往復再生", ko: "FFmpeg 반복 및 왕복 재생" },
  "ffmpeg:scene-detect": { "zh-Hant": "FFmpeg 場景偵測", "zh-Hans": "FFmpeg 场景检测", ja: "FFmpeg シーン検出", ko: "FFmpeg 장면 감지" },
  "ffmpeg:adjust": { "zh-Hant": "FFmpeg 畫面調整", "zh-Hans": "FFmpeg 画面调整", ja: "FFmpeg 色調整", ko: "FFmpeg 화면 조정" },
  "ffmpeg:freeze": { "zh-Hant": "FFmpeg 定格", "zh-Hans": "FFmpeg 定格", ja: "FFmpeg フリーズ", ko: "FFmpeg 정지 화면" },
  "ffmpeg:sequence": { "zh-Hant": "FFmpeg 時間線", "zh-Hans": "FFmpeg 时间线", ja: "FFmpeg タイムライン", ko: "FFmpeg 타임라인" },
  "ffmpeg:export": { "zh-Hant": "FFmpeg 匯出", "zh-Hans": "FFmpeg 导出", ja: "FFmpeg 書き出し", ko: "FFmpeg 내보내기" },
};

// Name to show for a canvas node in the given UI locale; falls back to the English catalog name.
export function canvasModelDisplayName(spec: Pick<CanvasModelSpec, "id" | "name">, locale: string): string {
  return CANVAS_MODEL_LOCAL_NAMES[spec.id]?.[locale as LocaleId] ?? spec.name;
}
