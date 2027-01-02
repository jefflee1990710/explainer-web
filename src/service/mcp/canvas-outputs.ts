import { createHash } from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb } from "@/dao/mongo";
import {
  extendJobsCollection,
  jutsuJobsCollection,
  teleportJobsCollection,
  charactersCollection,
  lifeShotsCollection,
  videosCollection,
} from "@/dao";
import { toPublicVideo, toPublicCharacter } from "@/presentation/serialize";
import type { CanvasNode } from "@/model/canvas";
import { readOwnedCanvas, commitGraphEdit } from "@/service/canvas/use-cases/graph-edit";
import { notifyGraphSaved } from "@/service/canvas/use-cases/notify-graph-saved";

export async function readVideo(clerkUserId: string, id: string) {
  const doc =
    ObjectId.isValid(id) &&
    (await (await videosCollection()).findOne({ _id: new ObjectId(id), clerkUserId }));
  if (!doc) throw Error("Video unavailable");
  return toPublicVideo(doc);
}

type Output = {
  id?: string;
  url?: string;
  kind?: string;
  caption?: string;
  prompt?: string;
  referenceImageUrl?: string;
  resultUrl?: string;
  previewUrl?: string | null;
  finalUrl?: string;
  reelUrl?: string;
  coverUrl?: string;
  status?: string;
  reelStatus?: string;
  coverStatus?: string;
  finalStatus?: string;
  frames?: Frame[];
  clips?: Frame[];
  versions?: Version[];
};
type Frame = {
  clipNumber: number;
  position?: string;
  submittedAt?: string;
  status: string;
  blobUrl?: string;
  outputUrl?: string;
};
type Version = {
  id: string;
  status: string;
  portraitUrl?: string;
  blueprintUrl?: string;
  profileUrl?: string;
};
type Source = {
  kind: "video" | "character" | "shot" | "extend" | "swap" | "teleport";
  id: string;
  slots: string[];
};
type Delivery = {
  _id: ObjectId;
  user: string;
  canvasId: string;
  tool: string;
  source?: Source;
  nodes: CanvasNode[];
  due?: Date;
  expires: Date;
};
let indexed = false;
async function queue() {
  const q = (await getDb()).collection<Delivery>("mcpCanvasDeliveries");
  if (!indexed) {
    await q.createIndex({ due: 1 });
    await q.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
    indexed = true;
  }
  return q;
}
const active = (s?: string) =>
  ["queued", "in_progress", "generating", "phase_a", "prepared", "rendering"].includes(s ?? "");
const slot = (f: Frame) => `${f.clipNumber}:${f.position ?? "clip"}:${f.submittedAt ?? ""}`;
function pending(tool: string, o: Output): Source | undefined {
  if (!o.id || !ObjectId.isValid(o.id)) return;
  const id = o.id;
  if (o.versions) {
    const slots = o.versions.filter((v) => active(v.status)).map((v) => v.id);
    if (slots.length) return { kind: "character", id, slots };
    return;
  }
  if (tool.includes("life_shot") && active(o.status)) return { kind: "shot", id, slots: [] };
  const slots = [...(o.frames ?? []), ...(o.clips ?? [])].filter((f) => active(f.status)).map(slot);
  if (active(o.reelStatus)) slots.push("reel");
  if (active(o.coverStatus)) slots.push("cover");
  if (active(o.finalStatus)) slots.push("final");
  if (tool === "create_simple_video" && !o.clips?.length && !o.frames?.some((f) => f.status === "failed"))
    slots.push("await-clip");
  if (slots.length) return { kind: "video", id, slots };
}
function scoped(o: Output, slots: string[]): Output {
  return {
    id: o.id,
    frames: o.frames?.filter((f) => slots.includes(slot(f))),
    clips: o.clips?.filter(
      (f) => slots.includes(slot(f)) || (slots.includes("await-clip") && f.clipNumber === 1),
    ),
    versions: o.versions?.filter((v) => slots.includes(v.id)),
    ...(slots.includes("reel") && { reelUrl: o.reelUrl, reelStatus: o.reelStatus }),
    ...(slots.includes("cover") && { coverUrl: o.coverUrl, coverStatus: o.coverStatus }),
    ...(slots.includes("final") && { finalUrl: o.finalUrl, finalStatus: o.finalStatus }),
  };
}
export function outputNodes(tool: string, o: Output, existing: CanvasNode[]) {
  const nodes: CanvasNode[] = [];
  const seen = new Set(existing.map((n) => n.id));
  function add(data: CanvasNode["data"]) {
    const id =
      "mcp-" +
      createHash("sha256")
        .update(data.mediaUrl ?? data.text ?? "")
        .digest("hex")
        .slice(0, 32);
    if (seen.has(id)) return;
    seen.add(id);
    nodes.push({
      id,
      type: data.mediaUrl ? "media" : "prompt",
      position: { x: 0, y: 0 },
      data: { label: tool, ...data },
    });
  }
  function media(url?: string, video = false) {
    if (url && /^https?:\/\//i.test(url)) add({ mediaUrl: url, mediaKind: video ? "video" : "image" });
  }
  if (typeof o.caption === "string" && o.caption) add({ text: o.caption });
  if (typeof o.prompt === "string" && o.prompt && tool.includes("wardrobe")) add({ text: o.prompt });
  media(o.url, o.kind === "video");
  media(o.referenceImageUrl);
  media(o.resultUrl);
  media(o.previewUrl ?? undefined);
  media(o.finalUrl, true);
  media(o.reelUrl, true);
  media(o.coverUrl);
  for (const f of [...(o.frames ?? []), ...(o.clips ?? [])])
    if (f.status === "completed") media(f.blobUrl || f.outputUrl, !f.position);
  for (const v of o.versions ?? []) {
    media(v.blueprintUrl);
    media(v.portraitUrl);
    media(v.profileUrl);
  }
  if (o.id && ObjectId.isValid(o.id) && (o.frames || o.versions || tool.includes("life_shot")))
    add({ text: `Scro ${o.versions ? "character" : o.frames ? "video" : "life shot"}: ${o.id}` });
  return nodes;
}
async function latest(user: string, source: Source): Promise<Output> {
  const filter = { _id: new ObjectId(source.id), clerkUserId: user };
  if (source.kind === "extend" || source.kind === "swap" || source.kind === "teleport") {
    const doc =
      source.kind === "extend"
        ? await (await extendJobsCollection()).findOne(filter)
        : source.kind === "swap"
          ? await (await jutsuJobsCollection()).findOne(filter)
          : await (await teleportJobsCollection()).findOne(filter);
    if (!doc) throw Error("Job unavailable");
    return { status: doc.status, finalUrl: doc.status === "completed" ? doc.outputVideoUrl : undefined };
  }
  if (source.kind === "video") return scoped(await readVideo(user, source.id), source.slots);
  if (source.kind === "character") {
    const doc = await (await charactersCollection()).findOne(filter);
    if (doc) return scoped(toPublicCharacter(doc), source.slots);
  } else {
    const doc = await (await lifeShotsCollection()).findOne(filter);
    if (doc) return { id: source.id, status: doc.status, resultUrl: doc.resultUrl };
  }
  throw Error("Output unavailable");
}
async function deliver(row: Delivery) {
  const { _id, user, canvasId, source, tool } = row;
  const project = await readOwnedCanvas(user, canvasId);
  if (!project || row.expires.getTime() < Date.now()) {
    await (await queue()).deleteOne({ _id });
    throw Error("Delivery unavailable");
  }
  const result = source ? await latest(user, source) : undefined;
  const more =
    result &&
    source &&
    (source.kind === "video" || source.kind === "character"
      ? pending(source.slots.includes("await-clip") ? tool : "refresh_video", result)
      : active(result.status)
        ? source
        : undefined);
  const seen = new Set(project.nodes.map((n) => n.id));
  const nodes = row.nodes.filter((n) => !seen.has(n.id));
  if (result) nodes.push(...outputNodes(tool, result, [...project.nodes, ...nodes]));
  if (nodes.length) {
    const x = Math.max(-450, ...project.nodes.map((n) => n.position.x)) + 450;
    nodes.forEach((n, i) => {
      n.position = { x: x + 450 * Math.floor(i / 6), y: (i % 6) * 520 };
    });
    const saved = await commitGraphEdit(user, canvasId, {
      turnId: String(_id),
      delta: { nodes: nodes.map((after) => ({ id: after.id, after })), edges: [], groups: [] },
    });
    if (!saved?.applied || saved.conflicts) throw Error("Canvas busy");
    await notifyGraphSaved(canvasId);
  }
  const q = await queue();
  if (more)
    await q.updateOne({ _id }, { $set: { source: more, nodes: [], due: new Date(Date.now() + 30000) } });
  else await q.deleteOne({ _id });
  return { callId: String(_id), canvasId, added: nodes.length, status: more ? "pending" : "synced" };
}
// Public legacy responses include unrelated clips and previous versions. Never mirror the entire project.
export function selectOutput(
  tool: string,
  o: Output,
  args: { clipNumber?: number; clipNumbers?: number[]; kind?: string; position?: string; versionId?: string },
): Output {
  if (o.versions) {
    if (tool === "refresh_character") return { id: o.id, versions: [] };
    const current = o.versions.filter((v) => active(v.status)).slice(-1);
    const versions = current.length
      ? current
      : o.versions.filter((v) => v.id === args.versionId || tool === "create_character");
    return { id: o.id, versions, previewUrl: tool === "create_character" ? o.previewUrl : undefined };
  }
  if (!o.frames && !o.clips) return o;
  const ref = { id: o.id, frames: [] };
  if (tool === "compose_reel") return { ...ref, reelStatus: o.reelStatus, reelUrl: o.reelUrl };
  if (tool === "generate_reel_cover") return { ...ref, coverStatus: o.coverStatus, coverUrl: o.coverUrl };
  if (tool === "export_final_video") return { ...ref, finalStatus: o.finalStatus, finalUrl: o.finalUrl };
  if (!/^(generate_|regenerate_|create_simple_video|extend_clip_video|apply_clip_)/.test(tool)) return ref;
  const selected = (f: Frame) =>
    args.clipNumber
      ? args.clipNumber === f.clipNumber
      : args.clipNumbers
        ? args.clipNumbers.includes(f.clipNumber)
        : active(f.status);
  const frames =
    args.kind === "frames" ||
    /^(regenerate_|generate_clip_frames|generate_all_scene_images|generate_remaining|create_simple_video)/.test(
      tool,
    );
  const clips =
    args.kind === "videos" ||
    /^(generate_clip_video|generate_all_clips|generate_remaining|create_simple_video|extend_|apply_clip_)/.test(
      tool,
    );
  return {
    id: o.id,
    frames: frames
      ? o.frames?.filter((f) => selected(f) && (!args.position || args.position === f.position))
      : [],
    clips: clips ? o.clips?.filter(selected) : [],
  };
}
export async function attachOutput(
  user: string,
  canvasId: string,
  _id: ObjectId,
  tool: string,
  value: unknown,
  input: unknown,
) {
  if (
    !value ||
    typeof value !== "object" ||
    /^(delete_|rename_|set_|save_character_|save_cover_|update_video_edit|update_clip_|update_phase_|update_video_brief)/.test(
      tool,
    )
  )
    return;
  const result = value as Output & { jobId?: string; project?: Output; character?: Output; item?: Output };
  const args = input as {
    clipNumber?: number;
    clipNumbers?: number[];
    kind?: string;
    position?: string;
    versionId?: string;
  };
  const o = selectOutput(tool, result.project ?? result.character ?? result.item ?? result, args);
  const jobKind =
    tool === "extend_clip_video"
      ? "extend"
      : tool === "apply_clip_scro_swap"
        ? "swap"
        : tool === "apply_clip_teleport"
          ? "teleport"
          : undefined;
  const source: Source | undefined =
    jobKind && result.jobId && ObjectId.isValid(result.jobId)
      ? { kind: jobKind, id: result.jobId, slots: [] }
      : pending(tool, o);
  const nodes = outputNodes(tool, jobKind ? { id: o.id, frames: [] } : o, []);
  if (result.character && result.item) nodes.push(...outputNodes(tool, result.item, nodes));
  if (!source && !nodes.length) return;
  const row = {
    _id,
    user,
    canvasId,
    tool,
    nodes,
    source,
    due: new Date(Date.now() + 60000),
    expires: new Date(Date.now() + 86400000),
  };
  try {
    await (await queue()).insertOne(row);
  } catch {
    return {
      status: "delivery_not_recorded",
      warning: "Creation succeeded. Keep the returned result; do not repeat generation.",
    };
  }
  try {
    return await deliver(row);
  } catch {
    return {
      callId: String(_id),
      status: "retry_pending",
      instruction: "Use canvas_sync, never repeat generation.",
    };
  }
}
export async function retryOutput(user: string, canvasId: string, _id: ObjectId) {
  const row = await (await queue()).findOne({ _id, user, canvasId });
  if (!row) throw Error("No pending delivery here");
  return deliver(row);
}
export async function deliverPending() {
  const q = await queue();
  const rows = await q
    .find({ due: { $lte: new Date() } })
    .sort({ due: 1 })
    .limit(25)
    .toArray();
  for (const row of rows) {
    try {
      await deliver(row);
    } catch {
      await q.updateOne({ _id: row._id }, { $set: { due: new Date(Date.now() + 120000) } });
    }
  }
}
