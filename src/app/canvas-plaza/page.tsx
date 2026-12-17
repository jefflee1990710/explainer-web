import type { Metadata } from "next";
import { listPlazaAction } from "@/presentation/actions/canvas-plaza";
import { PolicyLayout } from "@/presentation/components/legal/policy-layout";
import { getAuthSession } from "@/service/auth";
import { readPlazaPreview } from "@/service/canvas/sharing/plaza";
import { PlazaGallery } from "./plaza-gallery";

const galleryMetadata: Metadata = { title: "Canvas Plaza · Scro", referrer: "no-referrer" };

export async function generateMetadata({ searchParams }: PageProps<"/canvas-plaza">): Promise<Metadata> {
  const { id } = await searchParams;
  if (typeof id !== "string") return galleryMetadata;
  const post = await readPlazaPreview(id).catch(() => null);
  if (!post?.coverUrl) return galleryMetadata;

  // Keep each shared canvas distinct when social platforms cache previews.
  const url = `/canvas-plaza?id=${id}`;
  const { title, description, coverUrl } = post;
  const images = [{ url: coverUrl, alt: title }];
  return {
    ...galleryMetadata,
    title, description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Scro", url, title, description, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default async function CanvasPlazaPage() {
  // Keep the gallery usable if the first page needs a retry.
  const [session, initial] = await Promise.all([getAuthSession(), listPlazaAction().catch(() => null)]);
  return (
    <PolicyLayout>
      <PlazaGallery initial={initial} signedIn={Boolean(session)} />
    </PolicyLayout>
  );
}
