// Curated workflow templates for the Interactive Node Canvas Editor (/app/canvas).

import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import { EXPLAINER_CARD_LENGTH_DEFAULT } from "@/service/canvas/directors/explainer-length";
import {
  OPENROUTER_SEEDREAM_5_PRO_IMAGE_MODEL,
  OPENROUTER_WAN_3_VIDEO_MODEL,
} from "@/service/openrouter/generate";

export type CanvasStarterTemplateId =
  | "talking-head"
  | "explainer"
  | "scro-swap"
  | "teleport"
  | "merge-reel"
  | "text-image-video"
  | "first-video"
  | "seedance"
  | "instagram-reel"
  | "product-ad"
  | "heygen-avatar"
  | "ai-images";

export type CanvasStarterTemplate = {
  id: CanvasStarterTemplateId;
  name: {
    "zh-Hant": string;
    en: string;
  };
  description: {
    "zh-Hant": string;
    en: string;
  };
};

export const CANVAS_STARTER_TEMPLATES: readonly CanvasStarterTemplate[] = [
  {
    id: "talking-head",
    name: {
      "zh-Hant": "Talking Head 對鏡口播",
      en: "Talking Head (TTS → Avatar)",
    },
    description: {
      "zh-Hant": "用 AI 配音，再駁入 Talking Head 生成 1080p 真人口播短片",
      en: "Synthesize speech with ElevenLabs TTS and drive Talking Head lip-sync",
    },
  },
  {
    id: "explainer",
    name: {
      "zh-Hant": "Explainer AI 解說短片",
      en: "AI Explainer Video",
    },
    description: {
      "zh-Hant": "輸入主題或文章，自動規劃分鏡、白板／剪紙圖表與旁白成片",
      en: "Turn any topic into a multi-clip animated explainer with voiceover",
    },
  },
  {
    id: "scro-swap",
    name: {
      "zh-Hant": "Scro Swap 角色／穿搭換角",
      en: "Scro Swap Character Remix",
    },
    description: {
      "zh-Hant": "拖入來源影片與角色參考圖，一鍵替換畫面人物並保留原本動作光影",
      en: "Swap the person in any video into your AI character while keeping motion",
    },
  },
  {
    id: "teleport",
    name: {
      "zh-Hant": "Teleport 實景換場",
      en: "Teleport Scene Relocate",
    },
    description: {
      "zh-Hant": "鎖住原片人物與動作，直接把人傳送到全新背景或場景",
      en: "Keep the subject and performance while relocating them into a new scene",
    },
  },
  {
    id: "merge-reel",
    name: {
      "zh-Hant": "多段合併配音剪輯",
      en: "Multi-Clip Merge & Voice Mix",
    },
    description: {
      "zh-Hant": "自動串接多段影片，再與 AI 旁白或音樂混音成片",
      en: "Join multiple clips automatically and mix AI voiceover or music into one reel",
    },
  },
  {
    id: "text-image-video",
    name: {
      "zh-Hant": "文生圖 → 圖生影片",
      en: "Text → Image → Video",
    },
    description: {
      "zh-Hant": "用 Seedream 5.0 Pro 出圖，直接接成 Wan 3.0 起始幀生成短片",
      en: "Generate a keyframe with Seedream 5.0 Pro and animate it with Wan 3.0",
    },
  },
  { id: "first-video", name: { en: "My first video", "zh-Hant": "我的第一支影片" }, description: { en: "Seedream 5.5 → Muse Video 2 · 5s · 16:9", "zh-Hant": "Seedream 5.5 → Muse Video 2 · 5 秒 · 16:9" } },
  { id: "seedance", name: { en: "Seedance 2.5", "zh-Hant": "Seedance 2.5" }, description: { en: "Text to video · 4s · 480p", "zh-Hant": "文字生成影片 · 4 秒 · 480p" } },
  { id: "instagram-reel", name: { en: "Instagram Reel", "zh-Hant": "Instagram 短片" }, description: { en: "Text → Muse Video 2 · 5s · 9:16", "zh-Hant": "文字 → Muse Video 2 · 5 秒 · 9:16" } },
  { id: "product-ad", name: { en: "Product ad", "zh-Hant": "商品廣告" }, description: { en: "Upload a product photo → Muse · 5s · 9:16", "zh-Hant": "上傳商品照 → Muse · 5 秒 · 9:16" } },
  { id: "heygen-avatar", name: { en: "HeyGen avatar", "zh-Hant": "HeyGen 虛擬人" }, description: { en: "AI portrait + voice → Avatar IV · ~5s", "zh-Hant": "AI 人像與配音 → Avatar IV · 約 5 秒" } },
  { id: "ai-images", name: { en: "AI images", "zh-Hant": "AI 圖片" }, description: { en: "Text → Seedream 5.5 · 1K · 1:1", "zh-Hant": "文字 → Seedream 5.5 · 1K · 1:1" } },
];

export function isCanvasStarterTemplateId(raw?: string): raw is CanvasStarterTemplateId {
  return CANVAS_STARTER_TEMPLATES.some((tpl) => tpl.id === raw);
}

// Instantiates fresh node/edge IDs for a starter template so users can load it
// cleanly into a blank or existing canvas without ID collisions.
export function instantiateCanvasTemplate(
  templateId: CanvasStarterTemplateId,
  idPrefix = `tpl-${Date.now().toString(36)}`,
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const id = (suffix: string) => `${idPrefix}-${suffix}`;

  if (templateId === "talking-head") {
    const promptId = id("script");
    const ttsId = id("tts");
    const talkingId = id("talking-head");
    return {
      nodes: [
        {
          id: promptId,
          type: "prompt",
          position: { x: 40, y: 120 },
          data: {
            label: "Script",
            text: "大家好，今日同大家分享點樣用 Scro Canvas 一站式製作 AI 網紅口播短片。",
          },
        },
        {
          id: ttsId,
          type: "model",
          position: { x: 360, y: 120 },
          data: {
            modelId: "scro:tts",
            presetId: "natural",
            prompt: "",
            toolParams: { language: "yue", voicePreset: "cathy", ttsSpeed: 1 },
            status: "idle",
          },
        },
        {
          id: talkingId,
          type: "model",
          position: { x: 740, y: 80 },
          data: {
            modelId: "scro:talking-head",
            presetId: "9:16",
            aspectRatio: "9:16",
            prompt: "",
            toolParams: { language: "yue", framing: "collarbone-close" },
            status: "idle",
          },
        },
      ],
      edges: [
        {
          id: id("e-script-tts"),
          source: promptId,
          sourceHandle: "output",
          target: ttsId,
          targetHandle: "prompt",
        },
        {
          id: id("e-tts-talking"),
          source: ttsId,
          sourceHandle: "output",
          target: talkingId,
          targetHandle: "refAudio",
        },
      ],
    };
  }

  if (templateId === "explainer") {
    const promptId = id("topic");
    const expId = id("explainer");
    return {
      nodes: [
        {
          id: promptId,
          type: "prompt",
          position: { x: 80, y: 120 },
          data: {
            label: "Topic",
            text: "用 3 個簡單比喻解釋乜嘢係復利效應，適合 IG Reels 觀眾。",
          },
        },
        {
          id: expId,
          type: "model",
          position: { x: 420, y: 80 },
          data: {
            modelId: "scro:explainer",
            presetId: "9:16",
            aspectRatio: "9:16",
            prompt: "",
            toolParams: {
              plannerMode: true,
              skillSlug: "cartoon-explainer-video-director",
              language: "yue",
              durationPreset: EXPLAINER_CARD_LENGTH_DEFAULT,
            },
            status: "idle",
          },
        },
      ],
      edges: [
        {
          id: id("e-topic-exp"),
          source: promptId,
          sourceHandle: "output",
          target: expId,
          targetHandle: "prompt",
        },
      ],
    };
  }

  if (templateId === "scro-swap") {
    const vidId = id("source-video");
    const swapId = id("scro-swap");
    return {
      nodes: [
        {
          id: vidId,
          type: "media",
          position: { x: 80, y: 120 },
          data: {
            label: "Source Video (Upload)",
            mediaKind: "video",
            mediaUrl: "",
          },
        },
        {
          id: swapId,
          type: "model",
          position: { x: 400, y: 80 },
          data: {
            modelId: "scro:swap",
            presetId: "9:16",
            aspectRatio: "9:16",
            durationSeconds: 6,
            prompt: "",
            toolParams: { directorMode: true, swapMode: "character", sectionStart: 0, sectionLength: 6 },
            status: "idle",
          },
        },
      ],
      edges: [
        {
          id: id("e-vid-swap"),
          source: vidId,
          sourceHandle: "output",
          target: swapId,
          targetHandle: "video",
        },
      ],
    };
  }

  if (templateId === "teleport") {
    const vidId = id("source-video");
    const teleportId = id("teleport");
    return {
      nodes: [
        {
          id: vidId,
          type: "media",
          position: { x: 60, y: 40 },
          data: {
            label: "Source Video (Upload)",
            mediaKind: "video",
            mediaUrl: "",
          },
        },
        {
          id: teleportId,
          type: "model",
          position: { x: 400, y: 120 },
          data: {
            modelId: "scro:teleport",
            presetId: "9:16",
            aspectRatio: "9:16",
            durationSeconds: 6,
            prompt: "",
            status: "idle",
            toolParams: {
              directorMode: true,
              sectionStart: 0,
              sectionLength: 6,
              sceneText: "Modern minimalist Tokyo coffee bar with warm morning window light",
            },
          },
        },
      ],
      edges: [
        {
          id: id("e-vid-tp"),
          source: vidId,
          sourceHandle: "output",
          target: teleportId,
          targetHandle: "video",
        },
      ],
    };
  }

  if (templateId === "merge-reel") {
    const clip1Id = id("clip-1");
    const clip2Id = id("clip-2");
    const concatId = id("concat");
    const ttsId = id("tts");
    const muxId = id("audio-mux");
    return {
      nodes: [
        {
          id: clip1Id,
          type: "media",
          position: { x: 40, y: 20 },
          data: { label: "Clip 1", mediaKind: "video", mediaUrl: "" },
        },
        {
          id: clip2Id,
          type: "media",
          position: { x: 40, y: 240 },
          data: { label: "Clip 2", mediaKind: "video", mediaUrl: "" },
        },
        {
          id: concatId,
          type: "model",
          position: { x: 360, y: 80 },
          data: {
            modelId: "ffmpeg:concat",
            presetId: "pad-200ms",
            toolParams: { ffmpegTransition: "pad-200ms" },
            status: "idle",
          },
        },
        {
          id: ttsId,
          type: "model",
          position: { x: 360, y: 340 },
          data: {
            modelId: "scro:tts",
            presetId: "natural",
            prompt: "兩段影片無縫接駁完成，配埋高清旁白。",
            toolParams: { language: "yue", voicePreset: "alan", ttsSpeed: 1 },
            status: "idle",
          },
        },
        {
          id: muxId,
          type: "model",
          position: { x: 740, y: 160 },
          data: {
            modelId: "ffmpeg:audio-mux",
            presetId: "replace",
            toolParams: { ffmpegMixMode: "replace", ffmpegAudioGainDb: 0 },
            status: "idle",
          },
        },
      ],
      edges: [
        {
          id: id("e-c1-concat"),
          source: clip1Id,
          sourceHandle: "output",
          target: concatId,
          targetHandle: "videos",
        },
        {
          id: id("e-c2-concat"),
          source: clip2Id,
          sourceHandle: "output",
          target: concatId,
          targetHandle: "videos",
        },
        {
          id: id("e-concat-mux"),
          source: concatId,
          sourceHandle: "output",
          target: muxId,
          targetHandle: "video",
        },
        {
          id: id("e-tts-mux"),
          source: ttsId,
          sourceHandle: "output",
          target: muxId,
          targetHandle: "refAudio",
        },
      ],
    };
  }

  if (templateId !== "text-image-video") {
    const ratio = templateId === "ai-images" ? "1:1" : templateId === "first-video" || templateId === "seedance" ? "16:9" : "9:16";
    const nodes: CanvasNode[] = [];
    const edges: CanvasEdge[] = [];
    const wire = (from: string, to: string, targetHandle: CanvasEdge['targetHandle']) => {
      edges.push({ id: id(`e-${from}-${to}`), source: id(from), sourceHandle: "output", target: id(to), targetHandle });
    };
    const brief = (text: string, y = 100) => nodes.push({
      id: id("brief"), type: "prompt", position: { x: 40, y }, data: { label: "Brief", text },
    });
    const model = (key: string, x: number, y: number, data: CanvasNode['data']) => nodes.push({
      id: id(key), type: "model", position: { x, y }, data: { status: "idle", prompt: "", ...data },
    });
    const visual = { aspectRatio: ratio, presetId: ratio } as const;
    const still = { ...visual, modelId: "openrouter:bytedance-seed/seedream-5-5", resolution: "1k" } as const;
    const muse = { ...visual, modelId: "openrouter:meta/muse-video-2", durationSeconds: 5, resolution: "720p" } as const;
    switch (templateId) {
      case "first-video":
      case "ai-images":
        brief("A tiny orange sailboat on an alpine lake at sunrise, mist above the water, editorial travel photography.");
        model("still", 440, 100, still);
        wire("brief", "still", "prompt");
        if (templateId === "first-video") {
          // Muse accepts image references, not fixed starting frames.
          model("video", 930, 100, { ...muse, prompt: "Track the boat as it glides across the lake. Soft ripples spread through the mist." });
          wire("still", "video", "refImages");
        }
        break;
      case "heygen-avatar":
        brief("Hi! Welcome to my studio. Let's make something together.", 700);
        model("portrait", 440, 40, { ...still, prompt: "Front-facing head and shoulders portrait of an adult presenter, relaxed smile, clear unobstructed lips, bright studio background." });
        model("voice", 440, 700, { modelId: "scro:tts", presetId: "natural", toolParams: { language: "en", ttsSpeed: 1 } });
        model("avatar", 930, 340, { ...visual, modelId: "openrouter:heygen/avatar-iv" });
        wire("brief", "voice", "prompt");
        wire("portrait", "avatar", "startImage");
        wire("voice", "avatar", "refAudio");
        break;
      case "product-ad":
        nodes.push({ id: id("product"), type: "media", position: { x: 40, y: 40 }, data: { label: "Upload product photo", mediaKind: "image" } });
        model("video", 480, 40, { ...muse, prompt: "Keep the exact product and label from the photo. Orbit slowly as a soft highlight sweeps across it, ending on a centered hero shot." });
        wire("product", "video", "refImages");
        break;
      case "instagram-reel":
        brief("Vertical macro shot of espresso pouring over ice. Follow the cream swirling through the glass and pull back to reveal a sunny café.");
        model("video", 440, 100, muse);
        wire("brief", "video", "prompt");
        break;
      case "seedance":
        brief("A paper airplane launches from a rooftop and glides over a city at sunset. Follow it in a single sweeping shot.");
        model("video", 440, 100, { ...visual, modelId: "openrouter:bytedance/seedance-2.5", durationSeconds: 4, resolution: "480p" });
        wire("brief", "video", "prompt");
        break;
    }
    return { nodes, edges };
  }

  // "text-image-video"
  const promptId = id("prompt");
  const imgModelId = id("image-model");
  const vidModelId = id("video-model");

  return {
    nodes: [
      {
        id: promptId,
        type: "prompt",
        position: { x: 40, y: 140 },
        data: {
          label: "Prompt",
          text: "A sleek glass perfume bottle resting on wet volcanic basalt rock, soft golden rim lighting, commercial studio macro photography",
        },
      },
      {
        id: imgModelId,
        type: "model",
        position: { x: 360, y: 80 },
        data: {
          modelId: `openrouter:${OPENROUTER_SEEDREAM_5_PRO_IMAGE_MODEL}`,
          presetId: "9:16",
          aspectRatio: "9:16",
          prompt: "",
          status: "idle",
        },
      },
      {
        id: vidModelId,
        type: "model",
        position: { x: 760, y: 80 },
        data: {
          modelId: `openrouter:${OPENROUTER_WAN_3_VIDEO_MODEL}`,
          presetId: "9:16",
          aspectRatio: "9:16",
          prompt:
            "Slow cinematic dolly-in around the perfume bottle, subtle mist drifting across the dark basalt surface",
          status: "idle",
        },
      },
    ],
    edges: [
      {
        id: id("e-prompt-img"),
        source: promptId,
        sourceHandle: "output",
        target: imgModelId,
        targetHandle: "prompt",
      },
      {
        id: id("e-img-vid"),
        source: imgModelId,
        sourceHandle: "output",
        target: vidModelId,
        targetHandle: "startImage",
      },
    ],
  };
}
