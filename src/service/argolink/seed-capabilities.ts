// ArgoLink model-page capabilities checked 2026-12-02. Pure data shared by UI and execution.
export const SEED_IMAGE_ASPECTS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "2:1", "1:2", "9:21"];
export const SEED_VIDEO_ASPECTS = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"];
export const SEED_IMAGE_MODELS = ["seedream-5.0-pro", "seedream-5.0-flash", "seedream-5.5"];

// Preserve saved OpenRouter IDs, including 5-5, while sending the provider's dotted versions.
export function argolinkSeedModel(model: string): string | undefined {
  const slug = model.replace(/^(?:openrouter:)?(?:bytedance-seed|bytedance)\//, "");
  if (!/^seed(?:ream|ance)-/.test(slug)) return undefined;
  return slug.replace(/^seedream-(\d+)-(\d+)(?=-|$)/, "seedream-$1.$2");
}

export function seedVideoCapabilities(model: string) {
  switch (argolinkSeedModel(model)) {
    case "seedance-2.0":
      return { maxSeconds: 15, resolutions: ["480p", "720p", "1080p", "4k"], images: 9, videos: 3, audios: 3, total: 15, adaptiveFramesOnly: false, audioOnly: false };
    case "seedance-2.0-fast":
    case "seedance-2.0-mini":
      return { maxSeconds: 15, resolutions: ["480p", "720p"], images: 9, videos: 3, audios: 3, total: 15, adaptiveFramesOnly: false, audioOnly: false };
    case "seedance-2.5":
      return { maxSeconds: 30, resolutions: ["480p", "720p", "1080p", "4k"], images: 30, videos: 10, audios: 10, total: 50, adaptiveFramesOnly: true, audioOnly: true };
    case "seedance-2.5-flash":
      return { maxSeconds: 30, resolutions: ["480p", "720p"], images: 10, videos: 5, audios: 5, total: 20, adaptiveFramesOnly: true, audioOnly: true };
    default:
      return undefined;
  }
}
