import { registerCanvasTools } from "./canvas-tools";
import { readVideo } from "./canvas-outputs";
import { instructions, selectionField } from "./canvas-selection";
import { ObjectId } from "mongodb";
import * as z from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  createFolderAction,
  createVideoAction,
  getVideoAction,
  reviseProjectAction,
} from "@/service/project/actions";
import { approveStoryboardAction } from "@/service/generation/actions";
import {
  generateClipFramesAction,
  generateClipVideoAction,
  generateRemainingAction,
} from "@/service/clip/production";
import {
  createCharacterAction,
  getCharacterAction,
} from "@/service/character/actions";
import {
  charactersCollection,
  projectsCollection,
  videosCollection,
} from "@/dao";
import { resolveUserUsdBalance } from "@/service/billing/credit-balance";
import {
  getActiveSubscription,
  isSubscriptionActive,
  resolveSubscriptionMonthlyUsd,
} from "@/service/billing/credits";
import { formatUsd, formatUsdRate, storyboardRates } from "@/service/mcp/prices";
import { listPublicStyles } from "@/service/style/list";
import {
  BLUEPRINT_COST_USD,
  MIN_VIDEO_COST_USD,
  TALKING_HEAD_COST_PER_SECOND_USD,
  VIDEO_COST_PER_SECOND_USD,
} from "@/service/production-plan";
import type { AppUser } from "@/model/user";
import type { McpApiKey } from "@/model/mcp";
import { registerBriefTools } from "@/service/mcp/brief-tools";
import { registerCharacterTools } from "@/service/mcp/character-tools";
import { registerGenerationTools } from "@/service/mcp/generation-tools";
import { registerLifeTools } from "@/service/mcp/life-tools";
import { registerReelEditTools } from "@/service/mcp/reel-edit-tools";
import { registerWardrobeTools } from "@/service/mcp/wardrobe-tools";
import { fillVideoBrief, videoBriefFields } from "@/service/mcp/video-brief";
import { requireVideoApproval } from "@/service/mcp/video-approval";
import { wrapTool } from "@/service/mcp/wrap-tool";

export function createExplainerMcpServer(user: AppUser, apiKey: McpApiKey) {
  const server = new McpServer({
    name: "scro",
    version: "2.0.0",
  }, { instructions });
  registerCanvasTools(server, user, apiKey);

  server.registerTool(
    "get_account",
    {
      title: "Get account",
      description: "Return the authenticated Scro account USD Credit balance and subscription.",
      inputSchema: {},
    },
    wrapTool(user, apiKey, "get_account", async () => {
      const sub = await getActiveSubscription(user.clerkUserId);
      const balance = resolveUserUsdBalance(user);
      return {
        email: user.email,
        name: user.name,
        creditUsd: balance.creditUsd,
        creditLimitUsd: balance.creditLimitUsd,
        bonusCreditUsd: balance.bonusCreditUsd,
        monthlyCreditUsd: sub ? resolveSubscriptionMonthlyUsd(sub) : 0,
        subscribed: isSubscriptionActive(sub),
        planId: sub?.planId || null,
      };
    }),
  );

  server.registerTool(
    "list_folders",
    {
      title: "List folders",
      description: "List project folders (campaigns) for the account.",
      inputSchema: {},
    },
    wrapTool(user, apiKey, "list_folders", async () => {
      const folders = await projectsCollection();
      const docs = await folders
        .find({ clerkUserId: user.clerkUserId })
        .sort({ updatedAt: -1 })
        .limit(100)
        .toArray();
      return docs.map((f) => ({
        id: f._id.toHexString(),
        name: f.name,
        updatedAt: f.updatedAt,
      }));
    }),
  );

  server.registerTool(
    "list_videos",
    {
      title: "List videos",
      description: "List videos in a folder, or all recent videos if folderId omitted.",
      inputSchema: {
        folderId: z.string().optional().describe("Folder id"),
      },
    },
    wrapTool(user, apiKey, "list_videos", async ({ folderId }) => {
      const videos = await videosCollection();
      const filter: Record<string, unknown> = { clerkUserId: user.clerkUserId };
      if (folderId && ObjectId.isValid(folderId)) {
        filter.projectId = new ObjectId(folderId);
      }
      const docs = await videos
        .find(filter)
        .sort({ updatedAt: -1 })
        .limit(50)
        .toArray();
      return docs.map((v) => ({
        id: v._id.toHexString(),
        folderId: v.projectId?.toHexString() ?? null,
        status: v.status,
        topic: v.phaseA?.englishTitle || v.source?.slice(0, 80) || null,
        updatedAt: v.updatedAt,
      }));
    }),
  );

  server.registerTool(
    "get_video",
    {
      title: "Get video",
      description: "Fetch one video by id including storyboard status.",
      inputSchema: { videoId: z.string() },
    },
    wrapTool(user, apiKey, "get_video", async ({ videoId }) => {
      return readVideo(user.clerkUserId, videoId);
    }),
  );

  server.registerTool(
    "list_characters",
    {
      title: "List characters",
      description: "List character blueprints for the account.",
      inputSchema: {},
    },
    wrapTool(user, apiKey, "list_characters", async () => {
      const characters = await charactersCollection();
      const docs = await characters
        .find({ clerkUserId: user.clerkUserId })
        .sort({ updatedAt: -1 })
        .limit(100)
        .toArray();
      return docs.map((c) => ({
        id: c._id.toHexString(),
        name: c.name,
        styleId: c.styleId,
        versionCount: c.versions.length,
        updatedAt: c.updatedAt,
      }));
    }),
  );

  server.registerTool(
    "get_character",
    {
      title: "Get character",
      description: "Fetch one character blueprint by id.",
      inputSchema: { characterId: z.string() },
    },
    wrapTool(user, apiKey, "get_character", async ({ characterId }) => {
      const result = await getCharacterAction(characterId);
      if (!result.ok) throw new Error(result.error);
      return result.character;
    }),
  );

  server.registerTool(
    "list_styles",
    {
      title: "List styles",
      description: "List available visual styles.",
      inputSchema: {},
    },
    wrapTool(user, apiKey, "list_styles", async () => {
      const styles = await listPublicStyles();
      return styles.map(({ id, name }) => ({ id, name }));
    }),
  );

  server.registerTool(
    "create_folder",
    {
      title: "Create folder",
      description: "Create a named project folder (campaign).",
      inputSchema: { ...selectionField, name: z.string().min(1).max(80) },
    },
    wrapTool(user, apiKey, "create_folder", async ({ name }) => {
      const result = await createFolderAction(name);
      if (!result.ok) throw new Error(result.error);
      return result.folder;
    }),
  );

  server.registerTool(
    "create_video",
    {
      title: "Create video",
      description:
        "Create a video inside a folder and start storyboard generation. skillSlug comes from list_skills.",
      inputSchema: {
        ...selectionField,
        folderId: z.string(),
        ...videoBriefFields,
      },
    },
    wrapTool(user, apiKey, "create_video", async (args) => {
      const form = new FormData();
      form.set("projectId", args.folderId);
      await fillVideoBrief(form, args, user.clerkUserId);
      const result = await createVideoAction(form);
      if (!result.ok) throw new Error(result.error);
      return result.project;
    }),
  );

  server.registerTool(
    "revise_storyboard",
    {
      title: "Revise storyboard",
      description: "Re-run Phase A with revision notes while awaiting approval.",
      inputSchema: {
        ...selectionField,
        videoId: z.string(),
        note: z.string().min(1),
        clipsOnly: z.boolean().optional(),
      },
    },
    wrapTool(user, apiKey, "revise_storyboard", async (args) => {
      const form = new FormData();
      form.set("projectId", args.videoId);
      form.set("note", args.note);
      if (args.clipsOnly) form.set("clipsOnly", "1");
      const result = await reviseProjectAction(form);
      if (!result.ok) throw new Error(result.error);
      return result.project;
    }),
  );

  server.registerTool(
    "approve_storyboard",
    {
      title: "Approve storyboard",
      description: "Approve the storyboard and open per-clip production (free).",
      inputSchema: { ...selectionField, videoId: z.string() },
    },
    wrapTool(user, apiKey, "approve_storyboard", async ({ videoId }) => {
      const result = await approveStoryboardAction(videoId);
      if (!result.ok) throw new Error(result.error);
      return result.project;
    }),
  );

  server.registerTool(
    "generate_clip_frames",
    {
      title: "Generate clip frames",
      description: `Generate start/end frames for one clip (${storyboardRates}, inherited frames are free).`,
      inputSchema: {
        ...selectionField,
        videoId: z.string(),
        clipNumber: z.number().int().positive(),
      },
    },
    wrapTool(user, apiKey, "generate_clip_frames", async (args) => {
      const result = await generateClipFramesAction(args.videoId, args.clipNumber);
      if (!result.ok) throw new Error(result.error);
      const loaded = await getVideoAction(args.videoId);
      if (!loaded.ok) throw new Error(loaded.error);
      return loaded.project;
    }),
  );

  server.registerTool(
    "generate_clip_video",
    {
      title: "Generate clip video",
      description: `Generate or regenerate the rendered video for one clip (standard videos cost ${formatUsdRate(VIDEO_COST_PER_SECOND_USD)}, minimum ${formatUsd(MIN_VIDEO_COST_USD)}; sitting talking-head costs ${formatUsdRate(TALKING_HEAD_COST_PER_SECOND_USD)}, up to 120 seconds). Asks the user to approve before anything is queued.`,
      inputSchema: {
        ...selectionField,
        videoId: z.string(),
        clipNumber: z.number().int().positive(),
      },
      annotations: { destructiveHint: true },
    },
    wrapTool<{ videoId: string; clipNumber: number }>(
      user,
      apiKey,
      "generate_clip_video",
      async (args) => {
        await requireVideoApproval(
          server,
          `要產生 Clip ${args.clipNumber} 的影片嗎？這會扣除 USD Credit。`,
        );
        const result = await generateClipVideoAction(args.videoId, args.clipNumber);
        if (!result.ok) throw new Error(result.error);
        const loaded = await getVideoAction(args.videoId);
        if (!loaded.ok) throw new Error(loaded.error);
        return loaded.project;
      },
    ),
  );

  server.registerTool(
    "generate_remaining",
    {
      title: "Generate remaining",
      description:
        "Generate all remaining frames and videos for a project. Asks the user to approve before anything is queued, because this can render video.",
      inputSchema: { ...selectionField, videoId: z.string() },
      annotations: { destructiveHint: true },
    },
    wrapTool(user, apiKey, "generate_remaining", async ({ videoId }) => {
      await requireVideoApproval(
        server,
        "要補齊尚未完成的場景圖並產生影片嗎？產生影片會扣除 USD Credit。",
      );
      const result = await generateRemainingAction(videoId);
      if (!result.ok) throw new Error(result.error);
      return { project: result.project, skipped: result.skipped };
    }),
  );

  server.registerTool(
    "create_character",
    {
      title: "Create character",
      description: `Create a character blueprint (costs ${formatUsd(BLUEPRINT_COST_USD)}).`,
      inputSchema: {
        ...selectionField,
        name: z.string().min(1).max(40),
        styleId: z.string(),
        prompt: z.string().min(1).max(1200),
        referenceImageUrl: z.string().url().optional(),
      },
    },
    wrapTool(user, apiKey, "create_character", async (args) => {
      const form = new FormData();
      form.set("name", args.name);
      form.set("styleId", args.styleId);
      form.set("prompt", args.prompt);
      if (args.referenceImageUrl) {
        form.set("referenceImageUrl", args.referenceImageUrl);
      }
      const result = await createCharacterAction(form);
      if (!result.ok) throw new Error(result.error);
      return result.character;
    }),
  );

  const ctx = { server, user, apiKey };
  registerBriefTools(ctx);
  registerGenerationTools(ctx);
  registerReelEditTools(ctx);
  registerWardrobeTools(ctx);
  registerCharacterTools(ctx);
  registerLifeTools(ctx);

  return server;
}
